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

export interface PredictionLogDTO {
  id: string;
  externalMatchId: number;
  tournament: string;
  format: string;
  scheduledAt: string;
  teamAName: string;
  teamATag: string;
  teamBName: string;
  teamBTag: string;
  predictedSide: "A" | "B";
  predictedTeamName: string;
  predictedTeamTag: string;
  predictedProb: number;
  confidence: string;
  status: "PENDING" | "CORRECT" | "WRONG";
  winnerTeamName: string | null;
  scoreSummary: string | null;
}

export interface TrackRecordDTO {
  summary: {
    total: number;
    pending: number;
    settled: number;
    correct: number;
    wrong: number;
    accuracyPct: number;
  };
  logs: PredictionLogDTO[];
}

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
  const mergedPastMap = new Map<number, PandaScorePastMatch>();
  for (const m of storedPastMatches) mergedPastMap.set(m.id, m);

  if (isPandaScoreConfigured()) {
    try {
      const [psResult, freshPastHistory] = await Promise.all([
        fetchPandaScoreValorantMatchesWithMeta(15, forceRefresh),
        fetchPandaScorePastHistory(3, forceRefresh),
      ]);

      // Merge Neon persistent history + fresh PandaScore past matches (deduplicated)
      for (const m of freshPastHistory) mergedPastMap.set(m.id, m);

      const ratingModel = buildHistoricalRatingModel(
        Array.from(mergedPastMap.values())
      );
      historicalSampleSize = ratingModel.totalMatchesAnalyzed;
      backtest = ratingModel.backtest;
      sourceLabel = "PANDASCORE";
      fetchedAt = psResult.fetchedAt;

      const logsToInsert: Array<{
        externalMatchId: number;
        tournament: string;
        format: string;
        scheduledAt: Date;
        teamAExternalId: number;
        teamAName: string;
        teamATag: string;
        teamBExternalId: number;
        teamBName: string;
        teamBTag: string;
        predictedSide: string;
        predictedTeamId: number;
        predictedTeamName: string;
        predictedTeamTag: string;
        predictedProb: number;
        confidence: string;
      }> = [];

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

        // Auto-log every recommended side (skipDuplicates preserves original pre-match pick)
        if (
          prediction.recommendedSide === "A" ||
          prediction.recommendedSide === "B"
        ) {
          const isA = prediction.recommendedSide === "A";
          logsToInsert.push({
            externalMatchId: m.externalId,
            tournament: m.tournament,
            format: m.format,
            scheduledAt: new Date(m.scheduledAt),
            teamAExternalId: m.teamA.externalId,
            teamAName: m.teamA.name,
            teamATag: m.teamA.tag,
            teamBExternalId: m.teamB.externalId,
            teamBName: m.teamB.name,
            teamBTag: m.teamB.tag,
            predictedSide: prediction.recommendedSide,
            predictedTeamId: isA ? m.teamA.externalId : m.teamB.externalId,
            predictedTeamName: isA ? m.teamA.name : m.teamB.name,
            predictedTeamTag: isA ? m.teamA.tag : m.teamB.tag,
            predictedProb: isA ? prediction.winProbA : prediction.winProbB,
            confidence: prediction.confidence,
          });
        }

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

      if (logsToInsert.length > 0) {
        await prisma.predictionLog
          .createMany({ data: logsToInsert, skipDuplicates: true })
          .catch(() => {});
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

  // Auto-settle any PENDING PredictionLogs using already-fetched past matches (0 extra API calls)
  let trackRecord: TrackRecordDTO = {
    summary: {
      total: 0,
      pending: 0,
      settled: 0,
      correct: 0,
      wrong: 0,
      accuracyPct: 0,
    },
    logs: [],
  };

  try {
    const pendingLogs = await prisma.predictionLog.findMany({
      where: { status: "PENDING" },
    });

    for (const log of pendingLogs) {
      const finished = mergedPastMap.get(log.externalMatchId);
      if (!finished || !finished.winnerId) continue;

      const isCorrect = finished.winnerId === log.predictedTeamId;
      const winnerName =
        finished.winnerId === finished.teamAId
          ? finished.teamAName
          : finished.teamBName;
      const scoreSummary =
        finished.scoreA > 0 || finished.scoreB > 0
          ? `${finished.scoreA}-${finished.scoreB}`
          : null;

      await prisma.predictionLog.update({
        where: { id: log.id },
        data: {
          status: isCorrect ? "CORRECT" : "WRONG",
          winnerTeamName: winnerName,
          scoreSummary,
          settledAt: new Date(finished.endedAt),
        },
      });
    }

    const allLogs = await prisma.predictionLog.findMany({
      orderBy: { scheduledAt: "desc" },
      take: 50,
    });

    // Match top cards order: PENDING soonest-first (ASC), then settled most-recent-first (DESC)
    const sortedLogs = [...allLogs].sort((a, b) => {
      const aPending = a.status === "PENDING";
      const bPending = b.status === "PENDING";
      if (aPending && !bPending) return -1;
      if (!aPending && bPending) return 1;
      if (aPending && bPending) {
        return a.scheduledAt.getTime() - b.scheduledAt.getTime();
      }
      return b.scheduledAt.getTime() - a.scheduledAt.getTime();
    });

    let correct = 0;
    let wrong = 0;
    let pending = 0;
    for (const l of allLogs) {
      if (l.status === "CORRECT") correct += 1;
      else if (l.status === "WRONG") wrong += 1;
      else pending += 1;
    }
    const settled = correct + wrong;

    trackRecord = {
      summary: {
        total: allLogs.length,
        pending,
        settled,
        correct,
        wrong,
        accuracyPct:
          settled > 0 ? Number(((correct / settled) * 100).toFixed(1)) : 0,
      },
      logs: sortedLogs.slice(0, 20).map((l) => ({
        id: l.id,
        externalMatchId: l.externalMatchId,
        tournament: l.tournament,
        format: l.format,
        scheduledAt: l.scheduledAt.toISOString(),
        teamAName: l.teamAName,
        teamATag: l.teamATag,
        teamBName: l.teamBName,
        teamBTag: l.teamBTag,
        predictedSide: l.predictedSide === "B" ? "B" : "A",
        predictedTeamName: l.predictedTeamName,
        predictedTeamTag: l.predictedTeamTag,
        predictedProb: l.predictedProb,
        confidence: l.confidence,
        status:
          l.status === "CORRECT"
            ? "CORRECT"
            : l.status === "WRONG"
              ? "WRONG"
              : "PENDING",
        winnerTeamName: l.winnerTeamName,
        scoreSummary: l.scoreSummary,
      })),
    };
  } catch {
    // Graceful fallback if PredictionLog table isn't loaded yet before dev restart
  }

  return NextResponse.json({
    source: sourceLabel,
    fetchedAt,
    historicalSampleSize,
    storedHistoryCount: storedHistoricalRows.length,
    vlrPlayersTracked,
    backtest,
    trackRecord,
    oddsPapiEnabled: isOddsPapiConfigured(),
    picks,
  });
}
