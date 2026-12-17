import { NextResponse } from "next/server";
import { BetResult, MatchFormat, MatchStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  calculateEvPercent,
  calculatePaperTradingSummary,
  calculateQuarterKellyStake,
} from "@/lib/math-engine";

const VALID_FORMATS = new Set<MatchFormat>(["BO1", "BO3", "BO5"]);

export async function GET() {
  try {
    const simulations = await prisma.betSimulation.findMany({
      include: {
        selectedTeam: {
          select: { id: true, name: true, tag: true },
        },
        match: {
          select: {
            id: true,
            format: true,
            tournament: true,
            scheduledAt: true,
            teamA: { select: { id: true, name: true, tag: true } },
            teamB: { select: { id: true, name: true, tag: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const summary = calculatePaperTradingSummary(simulations);

    return NextResponse.json({ simulations, summary });
  } catch (error) {
    console.error("GET /api/simulations failed:", error);
    return NextResponse.json(
      { error: "Failed to load paper trading simulations" },
      { status: 500 }
    );
  }
}

interface CreateSimulationPayload {
  matchId?: string;
  teamAId?: string;
  teamBId?: string;
  format?: MatchFormat;
  tournament?: string;
  selectedTeamId: string;
  modelProb: number;
  bookmakerOdds: number;
  bankrollAtTime: number;
  closingOdds?: number | null;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Partial<CreateSimulationPayload>;

    const {
      matchId,
      teamAId,
      teamBId,
      format = "BO3",
      tournament = "VCT Analytics Simulation",
      selectedTeamId,
      modelProb,
      bookmakerOdds,
      bankrollAtTime,
      closingOdds,
    } = body;

    if (!selectedTeamId) {
      return NextResponse.json(
        { error: "selectedTeamId is required" },
        { status: 400 }
      );
    }

    if (
      typeof modelProb !== "number" ||
      !Number.isFinite(modelProb) ||
      modelProb <= 0 ||
      modelProb >= 1
    ) {
      return NextResponse.json(
        { error: "modelProb must be between 0 and 1" },
        { status: 400 }
      );
    }

    if (
      typeof bookmakerOdds !== "number" ||
      !Number.isFinite(bookmakerOdds) ||
      bookmakerOdds <= 1
    ) {
      return NextResponse.json(
        { error: "bookmakerOdds must be greater than 1.00" },
        { status: 400 }
      );
    }

    if (
      typeof bankrollAtTime !== "number" ||
      !Number.isFinite(bankrollAtTime) ||
      bankrollAtTime <= 0
    ) {
      return NextResponse.json(
        { error: "bankrollAtTime must be greater than 0" },
        { status: 400 }
      );
    }

    if (!VALID_FORMATS.has(format)) {
      return NextResponse.json(
        { error: "format must be BO1, BO3, or BO5" },
        { status: 400 }
      );
    }

    let resolvedMatchId = matchId;

    if (!resolvedMatchId) {
      if (!teamAId || !teamBId || teamAId === teamBId) {
        return NextResponse.json(
          { error: "Valid distinct teamAId and teamBId are required" },
          { status: 400 }
        );
      }

      // Reuse an existing upcoming match with the same pairing & format if available
      const existingMatch = await prisma.match.findFirst({
        where: {
          format,
          status: { in: [MatchStatus.UPCOMING, MatchStatus.LIVE] },
          OR: [
            { teamAId, teamBId },
            { teamAId: teamBId, teamBId: teamAId },
          ],
        },
        orderBy: { scheduledAt: "desc" },
      });

      if (existingMatch) {
        resolvedMatchId = existingMatch.id;
      } else {
        const createdMatch = await prisma.match.create({
          data: {
            teamAId,
            teamBId,
            format,
            tournament: tournament.trim() || "VCT Analytics Simulation",
            scheduledAt: new Date(),
            status: MatchStatus.UPCOMING,
          },
        });
        resolvedMatchId = createdMatch.id;
      }
    }

    const evPercent = Number(
      calculateEvPercent(modelProb, bookmakerOdds).toFixed(2)
    );
    const suggestedStake = Number(
      calculateQuarterKellyStake(
        modelProb,
        bookmakerOdds,
        bankrollAtTime
      ).toFixed(2)
    );

    const parsedClosingOdds =
      typeof closingOdds === "number" &&
      Number.isFinite(closingOdds) &&
      closingOdds > 1
        ? closingOdds
        : null;

    const created = await prisma.betSimulation.create({
      data: {
        matchId: resolvedMatchId,
        selectedTeamId,
        modelProb,
        bookmakerOdds,
        closingOdds: parsedClosingOdds,
        evPercent,
        suggestedStake,
        bankrollAtTime,
        result: BetResult.PENDING,
      },
      include: {
        selectedTeam: { select: { id: true, name: true, tag: true } },
        match: {
          select: {
            id: true,
            format: true,
            tournament: true,
            scheduledAt: true,
            teamA: { select: { id: true, name: true, tag: true } },
            teamB: { select: { id: true, name: true, tag: true } },
          },
        },
      },
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error("POST /api/simulations failed:", error);
    return NextResponse.json(
      { error: "Failed to log paper bet" },
      { status: 500 }
    );
  }
}
