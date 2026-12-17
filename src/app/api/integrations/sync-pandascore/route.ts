import { NextResponse } from "next/server";
import { Region } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  fetchPandaScoreValorantMatches,
  isPandaScoreConfigured,
} from "@/lib/providers/pandascore";

function inferRegion(location: string | null, league: string): Region {
  const text = `${location ?? ""} ${league}`.toUpperCase();
  if (
    text.includes("CN") ||
    text.includes("CHINA") ||
    text.includes("CHINESE")
  ) {
    return Region.CN;
  }
  if (
    text.includes("PACIFIC") ||
    text.includes("KR") ||
    text.includes("JP") ||
    text.includes("SG") ||
    text.includes("TH") ||
    text.includes("ID") ||
    text.includes("PH") ||
    text.includes("APAC")
  ) {
    return Region.PACIFIC;
  }
  if (
    text.includes("EMEA") ||
    text.includes("EU") ||
    text.includes("GB") ||
    text.includes("FR") ||
    text.includes("DE") ||
    text.includes("TR") ||
    text.includes("ES") ||
    text.includes("SE")
  ) {
    return Region.EMEA;
  }
  return Region.AMERICAS;
}

function normalize(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function POST() {
  if (!isPandaScoreConfigured()) {
    return NextResponse.json(
      { error: "PANDASCORE_API_KEY is not configured in .env" },
      { status: 400 }
    );
  }

  try {
    const psMatches = await fetchPandaScoreValorantMatches(15);
    const existingTeams = await prisma.team.findMany();

    let syncedTeams = 0;
    let syncedMatches = 0;

    async function findOrCreateTeam(input: {
      name: string;
      tag: string;
      location: string | null;
      league: string;
    }) {
      const normName = normalize(input.name);
      const normTag = normalize(input.tag);

      const found = existingTeams.find(
        (t) =>
          normalize(t.name) === normName ||
          normalize(t.tag) === normTag ||
          (normName.length >= 4 && normalize(t.name).includes(normName))
      );

      if (found) return found;

      // Ensure unique tag
      let candidateTag = input.tag.slice(0, 6).toUpperCase();
      let suffix = 1;
      while (
        existingTeams.some((t) => t.tag.toUpperCase() === candidateTag)
      ) {
        candidateTag = `${input.tag.slice(0, 4).toUpperCase()}${suffix}`;
        suffix += 1;
      }

      const created = await prisma.team.create({
        data: {
          name: input.name,
          tag: candidateTag,
          region: inferRegion(input.location, input.league),
          eloRating: 1500,
          confidenceScore: 0.45,
        },
      });

      existingTeams.push(created);
      syncedTeams += 1;
      return created;
    }

    for (const m of psMatches) {
      const teamA = await findOrCreateTeam({
        name: m.teamA.name,
        tag: m.teamA.tag,
        location: m.teamA.location,
        league: m.league,
      });
      const teamB = await findOrCreateTeam({
        name: m.teamB.name,
        tag: m.teamB.tag,
        location: m.teamB.location,
        league: m.league,
      });

      if (teamA.id === teamB.id) continue;

      const scheduledDate = new Date(m.scheduledAt);
      const windowStart = new Date(scheduledDate.getTime() - 12 * 3600 * 1000);
      const windowEnd = new Date(scheduledDate.getTime() + 12 * 3600 * 1000);

      const existingMatch = await prisma.match.findFirst({
        where: {
          teamAId: teamA.id,
          teamBId: teamB.id,
          scheduledAt: { gte: windowStart, lte: windowEnd },
        },
      });

      if (!existingMatch) {
        await prisma.match.create({
          data: {
            teamAId: teamA.id,
            teamBId: teamB.id,
            format: m.format,
            tournament: m.tournament,
            scheduledAt: scheduledDate,
            status: m.status,
          },
        });
        syncedMatches += 1;
      } else if (existingMatch.status !== m.status) {
        await prisma.match.update({
          where: { id: existingMatch.id },
          data: { status: m.status },
        });
      }
    }

    return NextResponse.json({
      ok: true,
      fetchedFromPandaScore: psMatches.length,
      syncedTeams,
      syncedMatches,
    });
  } catch (error) {
    console.error("POST /api/integrations/sync-pandascore failed:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to sync PandaScore matches",
      },
      { status: 500 }
    );
  }
}
