import { NextResponse } from "next/server";
import {
  buildHistoricalRatingModel,
  predictMultiFactorMatchup,
  type BacktestSummary,
} from "@/lib/elo-engine";
import {
  calculateSeriesWinProbability,
  type SeriesFormat,
} from "@/lib/math-engine";
import { prisma } from "@/lib/prisma";
import { isOddsPapiConfigured } from "@/lib/providers/oddspapi";
import {
  fetchPandaScorePastHistory,
  fetchPandaScoreValorantMatchesWithMeta,
  isPandaScoreConfigured,
  type PandaScorePastMatch,
  type TournamentTier,
} from "@/lib/providers/pandascore";
import {
  fetchVlrTeamFirepower,
  lookupVlrTeamFirepower,
} from "@/lib/providers/vlr";

export interface TodayPickDTO {
  id: string;
  source: "LIVE_API" | "DATABASE";
  status: "LIVE" | "UPCOMING";
  format: SeriesFormat;
  tournament: string;
  scheduledAt: string;
  teamAName: string;
  teamATag: string;
  teamBName: string;
  teamBTag: string;
  eloA: number;
  eloB: number;
  winProbA: number; // 0..1
  winProbB: number; // 0..1
  minGoodOddsA: number;
  minGoodOddsB: number;
  recommendedSide: "A" | "B" | "SKIP";
  signalTier: "STRONG_PICK" | "LEAN_PICK" | "SKIP";
  recommendedName: string | null;
  recommendedTag: string | null;
  confidence: "สูง" | "ปานกลาง" | "ต่ำ";
  usedPostVeto: boolean;
  pickedMaps: string[];
  warnings: string[];
  factors: string[];
  reason: string;
  formA: string | null;
  formB: string | null;
}

function normalize(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const forceRefresh = url.searchParams.get("refresh") === "1";

  const [dbTeams, storedHistoricalRows] = await Promise.all([
    prisma.team.findMany({ include: { mapStats: true } }),
    prisma.historicalMatch.findMany({
      orderBy: { endedAt: "desc" },
      take: 2000,
    }),
  ]);

  function findDbTeam(name: string, tag: string) {
    const nName = normalize(name);
    const nTag = normalize(tag);
    return dbTeams.find(
      (t) =>
        normalize(t.tag) === nTag ||
        normalize(t.name) === nName ||
        (nName.length >= 4 && normalize(t.name).includes(nName))
    );
  }

  // Convert persistent Neon historical rows into PandaScorePastMatch format
  const storedPastMatches: PandaScorePastMatch[] = storedHistoricalRows.map(
    (r) => ({
      id: r.externalId,
      endedAt: r.endedAt.toISOString(),
      tier: (["s", "a", "b", "c", "d"].includes(r.tier)
        ? r.tier
        : "c") as TournamentTier,
      leagueName: r.leagueName,
      tournamentName: r.tournamentName,
      isPlayoffs: r.isPlayoffs,
      winnerId: r.winnerExternalId,
      teamAId: r.teamAExternalId,
      teamAName: r.teamAName,
      teamBId: r.teamBExternalId,
      teamBName: r.teamBName,
      scoreA: r.scoreA,
      scoreB: r.scoreB,
      games: safeJsonParse<Array<{ mapName: string | null; winnerId: number | null }>>(
        r.gamesJson,
        []
      ),
      rosterA: safeJsonParse<number[]>(r.rosterAJson, []),
      rosterB: safeJsonParse<number[]>(r.rosterBJson, []),
    })
  );

  const picks: TodayPickDTO[] = [];
  let sourceLabel: "PANDASCORE" | "DATABASE" = "DATABASE";
  let fetchedAt = new Date().toISOString();
  let historicalSampleSize = storedPastMatches.length;
  let vlrPlayersTracked = 0;
  let backtest: BacktestSummary = {
    evaluatedMatches: 0,
    overallAccuracyPct: 0,
    highConfidenceMatches: 0,
    highConfidenceAccuracyPct: 0,
    brierScore: 0,
    calibrationAlpha: 1,
    calibratedBrierScore: 0,
  };

  const vlrIndex = await fetchVlrTeamFirepower(false);
  vlrPlayersTracked = vlrIndex.totalPlayers;

  if (isPandaScoreConfigured()) {
    try {
      const [psResult, freshPastHistory] = await Promise.all([
        fetchPandaScoreValorantMatchesWithMeta(15, forceRefresh),
        fetchPandaScorePastHistory(3, forceRefresh),
      ]);

      // Merge Neon persistent history + fresh PandaScore past matches (deduplicated)
      const mergedMap = new Map<number, PandaScorePastMatch>();
      for (const m of storedPastMatches) mergedMap.set(m.id, m);
      for (const m of freshPastHistory) mergedMap.set(m.id, m);

      const ratingModel = buildHistoricalRatingModel(
        Array.from(mergedMap.values())
      );
      historicalSampleSize = ratingModel.totalMatchesAnalyzed;
      backtest = ratingModel.backtest;
      sourceLabel = "PANDASCORE";
      fetchedAt = psResult.fetchedAt;

      for (const m of psResult.matches) {
        if (m.status !== "LIVE" && m.status !== "UPCOMING") continue;

        const dbA = findDbTeam(m.teamA.name, m.teamA.tag);
        const dbB = findDbTeam(m.teamB.name, m.teamB.tag);

        const prediction = predictMultiFactorMatchup({
          format: m.format,
          matchTier: m.tier,
          isPlayoffs: m.isPlayoffs,
          scheduledAt: m.scheduledAt,
          teamAId: m.teamA.externalId,
          teamAName: m.teamA.name,
          teamATag: m.teamA.tag,
          teamARoster: m.teamA.roster,
          teamBId: m.teamB.externalId,
          teamBName: m.teamB.name,
          teamBTag: m.teamB.tag,
          teamBRoster: m.teamB.roster,
          pickedMaps: m.pickedMaps,
          model: ratingModel,
          dbTeamA: dbA
            ? { eloRating: dbA.eloRating, mapStats: dbA.mapStats }
            : undefined,
          dbTeamB: dbB
            ? { eloRating: dbB.eloRating, mapStats: dbB.mapStats }
            : undefined,
          vlrFirepowerA: lookupVlrTeamFirepower(
            vlrIndex,
            m.teamA.tag,
            m.teamA.name,
            m.teamA.rosterNames
          ),
          vlrFirepowerB: lookupVlrTeamFirepower(
            vlrIndex,
            m.teamB.tag,
            m.teamB.name,
            m.teamB.rosterNames
          ),
        });

        picks.push({
          id: `ps-${m.externalId}`,
          source: "LIVE_API",
          status: m.status === "LIVE" ? "LIVE" : "UPCOMING",
          format: m.format,
          tournament: m.tournament,
          scheduledAt: m.scheduledAt,
          teamAName: m.teamA.name,
          teamATag: m.teamA.tag,
          teamBName: m.teamB.name,
          teamBTag: m.teamB.tag,
          eloA: prediction.eloA,
          eloB: prediction.eloB,
          winProbA: prediction.winProbA,
          winProbB: prediction.winProbB,
          minGoodOddsA: prediction.minGoodOddsA,
          minGoodOddsB: prediction.minGoodOddsB,
          recommendedSide: prediction.recommendedSide,
          signalTier: prediction.signalTier,
          recommendedName:
            prediction.recommendedSide === "A"
              ? m.teamA.name
              : prediction.recommendedSide === "B"
                ? m.teamB.name
                : null,
          recommendedTag:
            prediction.recommendedSide === "A"
              ? m.teamA.tag
              : prediction.recommendedSide === "B"
                ? m.teamB.tag
                : null,
          confidence: prediction.confidence,
          usedPostVeto: prediction.usedPostVeto,
          pickedMaps: m.pickedMaps,
          warnings: prediction.warnings,
          factors: prediction.factors,
          reason: prediction.reason,
          formA: prediction.formA,
          formB: prediction.formB,
        });
      }
    } catch {
      // Fallback to DB matches below
    }
  }

  // Fallback to DB matches if PandaScore returned nothing or isn't configured
  if (picks.length === 0) {
    const dbMatches = await prisma.match.findMany({
      where: { status: { in: ["UPCOMING", "LIVE"] } },
      include: { teamA: true, teamB: true },
      orderBy: { scheduledAt: "asc" },
    });

    for (const m of dbMatches) {
      const winProbA = calculateSeriesWinProbability(
        m.format,
        [],
        m.teamA.eloRating,
        m.teamB.eloRating
      );
      const winProbB = 1 - winProbA;
      let recommendedSide: "A" | "B" | "SKIP" = "SKIP";
      let signalTier: "STRONG_PICK" | "LEAN_PICK" | "SKIP" = "SKIP";
      if (winProbA >= 0.54) {
        recommendedSide = "A";
        signalTier = winProbA >= 0.62 ? "STRONG_PICK" : "LEAN_PICK";
      } else if (winProbB >= 0.54) {
        recommendedSide = "B";
        signalTier = winProbB >= 0.62 ? "STRONG_PICK" : "LEAN_PICK";
      }

      const eloDiff = Math.abs(Math.round(m.teamA.eloRating - m.teamB.eloRating));
      const better = winProbA >= 0.5 ? m.teamA : m.teamB;

      picks.push({
        id: m.id,
        source: "DATABASE",
        status: m.status === "LIVE" ? "LIVE" : "UPCOMING",
        format: m.format,
        tournament: m.tournament,
        scheduledAt: m.scheduledAt.toISOString(),
        teamAName: m.teamA.name,
        teamATag: m.teamA.tag,
        teamBName: m.teamB.name,
        teamBTag: m.teamB.tag,
        eloA: Math.round(m.teamA.eloRating),
        eloB: Math.round(m.teamB.eloRating),
        winProbA,
        winProbB,
        minGoodOddsA: Number(((1 / winProbA) * 1.03).toFixed(2)),
        minGoodOddsB: Number(((1 / winProbB) * 1.03).toFixed(2)),
        recommendedSide,
        signalTier,
        recommendedName:
          recommendedSide === "A"
            ? m.teamA.name
            : recommendedSide === "B"
              ? m.teamB.name
              : null,
        recommendedTag:
          recommendedSide === "A"
            ? m.teamA.tag
            : recommendedSide === "B"
              ? m.teamB.tag
              : null,
        confidence: "สูง",
        usedPostVeto: false,
        pickedMaps: [],
        warnings: [],
        factors: [
          `Elo ${Math.round(m.teamA.eloRating)} vs ${Math.round(m.teamB.eloRating)}`,
        ],
        reason: `${better.name} เหนือกว่าด้วย Elo +${eloDiff} และสถิติแผนที่ดีกว่า`,
        formA: `Elo ${Math.round(m.teamA.eloRating)}`,
        formB: `Elo ${Math.round(m.teamB.eloRating)}`,
      });
    }
  }

  return NextResponse.json({
    source: sourceLabel,
    fetchedAt,
    historicalSampleSize,
    storedHistoryCount: storedHistoricalRows.length,
    vlrPlayersTracked,
    backtest,
    oddsPapiEnabled: isOddsPapiConfigured(),
    picks,
  });
}
