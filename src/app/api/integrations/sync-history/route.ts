import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  fetchPandaScorePastHistory,
  isPandaScoreConfigured,
} from "@/lib/providers/pandascore";

/**
 * Syncs up to 500 recent completed Valorant matches from PandaScore
 * into Neon PostgreSQL (`HistoricalMatch`) so the Elo & Map Pool engine
 * accumulates deep multi-month history over time.
 */
export async function POST(request: Request) {
  if (!isPandaScoreConfigured()) {
    return NextResponse.json(
      { error: "PANDASCORE_API_KEY is not configured in .env" },
      { status: 400 }
    );
  }

  try {
    let pages = 5; // 500 matches (only 5 of 1,000 req/hr!)
    try {
      const body = (await request.json()) as { pages?: number };
      if (typeof body.pages === "number" && body.pages >= 1 && body.pages <= 10) {
        pages = Math.round(body.pages);
      }
    } catch {
      // Optional JSON body
    }

    const pastMatches = await fetchPandaScorePastHistory(pages, true);

    let inserted = 0;
    const existingIds = new Set(
      (
        await prisma.historicalMatch.findMany({
          where: {
            externalId: { in: pastMatches.map((m) => m.id) },
          },
          select: { externalId: true },
        })
      ).map((r) => r.externalId)
    );

    const newRecords = pastMatches
      .filter((m) => !existingIds.has(m.id))
      .map((m) => ({
        externalId: m.id,
        endedAt: new Date(m.endedAt),
        tier: m.tier,
        leagueName: m.leagueName,
        tournamentName: m.tournamentName,
        isPlayoffs: m.isPlayoffs,
        teamAExternalId: m.teamAId,
        teamAName: m.teamAName,
        teamBExternalId: m.teamBId,
        teamBName: m.teamBName,
        winnerExternalId: m.winnerId,
        scoreA: m.scoreA,
        scoreB: m.scoreB,
        gamesJson: JSON.stringify(m.games),
        rosterAJson: JSON.stringify(m.rosterA),
        rosterBJson: JSON.stringify(m.rosterB),
      }));

    if (newRecords.length > 0) {
      const res = await prisma.historicalMatch.createMany({
        data: newRecords,
        skipDuplicates: true,
      });
      inserted = res.count;
    }

    const totalStored = await prisma.historicalMatch.count();

    return NextResponse.json({
      ok: true,
      fetched: pastMatches.length,
      inserted,
      totalStored,
    });
  } catch (error) {
    console.error("POST /api/integrations/sync-history failed:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to sync historical matches",
      },
      { status: 500 }
    );
  }
}
