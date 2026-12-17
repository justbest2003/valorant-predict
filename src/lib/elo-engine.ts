import {
  ACTIVE_VALORANT_MAPS,
  calculateEloWinProbability,
  calculateMapWinProbability,
  calculateSeriesWinProbability,
  getRequiredMapsCount,
  type MapStatInput,
  type SeriesFormat,
} from "@/lib/math-engine";
import type {
  PandaScorePastMatch,
  TournamentTier,
} from "@/lib/providers/pandascore";
import type { TeamFirepowerProfile } from "@/lib/providers/vlr";

export interface TeamRatingProfile {
  teamId: number;
  name: string;
  elo: number;
  matchesPlayed: number;
  wins: number;
  losses: number;
  recentResults: Array<"W" | "L">; // newest last
  bestTier: TournamentTier;
  mapRecords: Record<string, { wins: number; losses: number }>;
  lastRoster: number[];
  matchTimestamps: number[]; // epoch ms of completed matches
}

export interface BacktestSummary {
  evaluatedMatches: number;
  overallAccuracyPct: number;
  highConfidenceMatches: number;
  highConfidenceAccuracyPct: number;
  brierScore: number;
  calibrationAlpha: number;
  calibratedBrierScore: number;
}

export interface HistoricalRatingModel {
  profiles: Map<number, TeamRatingProfile>;
  h2h: Map<string, { id1: number; id2: number; wins1: number; wins2: number }>;
  totalMatchesAnalyzed: number;
  calibrationAlpha: number;
  backtest: BacktestSummary;
}

const TIER_BASE_ELO: Record<TournamentTier, number> = {
  s: 1660,
  a: 1610,
  b: 1530,
  c: 1470,
  d: 1420,
  unknown: 1480,
};

const TIER_RANK: Record<TournamentTier, number> = {
  s: 5,
  a: 4,
  b: 3,
  c: 2,
  d: 1,
  unknown: 0,
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Applies Logistic Temperature Calibration to a raw probability:
 *   calibrated = sigmoid(alpha * logit(p))
 * Keeps 50% fixed at 50% while eliminating Elo overconfidence/underconfidence.
 */
export function applyProbabilityCalibration(
  rawProb: number,
  alpha: number
): number {
  const p = clamp(rawProb, 0.005, 0.995);
  const logit = Math.log(p / (1 - p));
  const scaled = alpha * logit;
  return clamp(1 / (1 + Math.exp(-scaled)), 0.06, 0.94);
}

/**
 * Fits optimal 1D Temperature Scaling parameter `alpha` in [0.45, 1.30]
 * by minimizing out-of-sample Log Loss on walk-forward historical predictions.
 */
function fitTemperatureAlpha(
  samples: Array<{ rawProb: number; actual: number }>
): { alpha: number; calibratedBrier: number } {
  if (samples.length < 20) {
    return { alpha: 1.0, calibratedBrier: 0 };
  }

  let bestAlpha = 1.0;
  let bestLogLoss = Number.POSITIVE_INFINITY;

  for (let a = 0.45; a <= 1.301; a += 0.025) {
    let loss = 0;
    for (const s of samples) {
      const cp = applyProbabilityCalibration(s.rawProb, a);
      loss +=
        s.actual === 1 ? -Math.log(cp) : -Math.log(1 - cp);
    }
    const avgLoss = loss / samples.length;
    if (avgLoss < bestLogLoss) {
      bestLogLoss = avgLoss;
      bestAlpha = a;
    }
  }

  let calBrierSum = 0;
  for (const s of samples) {
    const cp = applyProbabilityCalibration(s.rawProb, bestAlpha);
    calBrierSum += Math.pow(cp - s.actual, 2);
  }

  return {
    alpha: Number(bestAlpha.toFixed(2)),
    calibratedBrier: Number((calBrierSum / samples.length).toFixed(3)),
  };
}

function getTierLabel(tier: TournamentTier): string {
  switch (tier) {
    case "s":
      return "Tier S (Masters/Champions)";
    case "a":
      return "Tier A (VCT League)";
    case "b":
      return "Tier B (Challengers)";
    case "c":
      return "Tier C";
    case "d":
      return "Tier D";
    default:
      return "Unranked";
  }
}

function h2hKey(idA: number, idB: number): string {
  return idA < idB ? `${idA}:${idB}` : `${idB}:${idA}`;
}

function countRosterChanges(
  previousRoster: number[],
  currentRoster: number[]
): number {
  if (previousRoster.length < 4 || currentRoster.length < 4) return 0;
  const prevSet = new Set(previousRoster);
  let newPlayers = 0;
  for (const pid of currentRoster) {
    if (!prevSet.has(pid)) newPlayers += 1;
  }
  return newPlayers;
}

/**
 * Predicts expected map-pool advantage when Post-Veto maps aren't announced yet
 * by simulating each team banning their weakest map and comparing the remaining pool.
 */
function estimatePreVetoMapPoolEdge(
  profA: TeamRatingProfile | undefined,
  profB: TeamRatingProfile | undefined
): { adjustment: number; note: string | null } {
  if (!profA || !profB) return { adjustment: 0, note: null };

  const mapScores: Array<{ map: string; wrA: number; wrB: number; n: number }> =
    [];

  for (const map of ACTIVE_VALORANT_MAPS) {
    const rA = profA.mapRecords[map];
    const rB = profB.mapRecords[map];
    const nA = rA ? rA.wins + rA.losses : 0;
    const nB = rB ? rB.wins + rB.losses : 0;
    if (nA === 0 && nB === 0) continue;

    // Smoothed map win-rate toward 50%
    const wrA = rA ? (rA.wins + 1.5) / (nA + 3) : 0.5;
    const wrB = rB ? (rB.wins + 1.5) / (nB + 3) : 0.5;
    mapScores.push({ map, wrA, wrB, n: Math.min(nA, nB) });
  }

  if (mapScores.length < 3) return { adjustment: 0, note: null };

  // Simulate each team banning their worst map (Permaban)
  const banA = [...mapScores].sort((x, y) => x.wrA - y.wrA)[0]?.map;
  const remainingAfterA = mapScores.filter((m) => m.map !== banA);
  const banB = [...remainingAfterA].sort((x, y) => x.wrB - y.wrB)[0]?.map;
  const playable = remainingAfterA.filter((m) => m.map !== banB);

  if (playable.length === 0) return { adjustment: 0, note: null };

  const avgDiff =
    playable.reduce((sum, m) => sum + (m.wrA - m.wrB), 0) / playable.length;
  const adjustment = clamp(avgDiff * 0.14, -0.035, 0.035);

  if (Math.abs(adjustment) < 0.012) {
    return { adjustment, note: null };
  }

  return {
    adjustment,
    note: `Map Pool (${playable.length} ด่านหลังจำลองแบน): ${
      adjustment > 0 ? profA.name : profB.name
    } ได้เปรียบ`,
  };
}

/**
 * Builds a chronological Tier-weighted, recency-decayed, margin-adjusted,
 * Playoffs-weighted Elo + per-map stats + H2H + Roster + Walk-Forward Backtest model.
 */
export function buildHistoricalRatingModel(
  pastMatches: PandaScorePastMatch[]
): HistoricalRatingModel {
  const profiles = new Map<number, TeamRatingProfile>();
  const h2h = new Map<
    string,
    { id1: number; id2: number; wins1: number; wins2: number }
  >();

  // Process chronologically: oldest -> newest
  const chronological = [...pastMatches].sort(
    (a, b) => new Date(a.endedAt).getTime() - new Date(b.endedAt).getTime()
  );

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  // Walk-forward backtest accumulators (strictly out-of-sample!)
  let evalCount = 0;
  let evalCorrect = 0;
  let brierSum = 0;
  let highConfCount = 0;
  let highConfCorrect = 0;
  const calibrationSamples: Array<{ rawProb: number; actual: number }> = [];

  function ensureProfile(
    teamId: number,
    name: string,
    tier: TournamentTier
  ): TeamRatingProfile {
    const existing = profiles.get(teamId);
    if (existing) {
      if (TIER_RANK[tier] > TIER_RANK[existing.bestTier]) {
        existing.bestTier = tier;
      }
      return existing;
    }

    const created: TeamRatingProfile = {
      teamId,
      name,
      elo: TIER_BASE_ELO[tier],
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      recentResults: [],
      bestTier: tier,
      mapRecords: {},
      lastRoster: [],
      matchTimestamps: [],
    };
    profiles.set(teamId, created);
    return created;
  }

  for (const m of chronological) {
    const profA = ensureProfile(m.teamAId, m.teamAName, m.tier);
    const profB = ensureProfile(m.teamBId, m.teamBName, m.tier);

    // If roster changed >= 2 players before this match, regress Elo 20% toward tier mean
    if (countRosterChanges(profA.lastRoster, m.rosterA) >= 2) {
      profA.elo = 0.8 * profA.elo + 0.2 * TIER_BASE_ELO[profA.bestTier];
    }
    if (countRosterChanges(profB.lastRoster, m.rosterB) >= 2) {
      profB.elo = 0.8 * profB.elo + 0.2 * TIER_BASE_ELO[profB.bestTier];
    }

    const aWon = m.winnerId === m.teamAId;
    const expectedA = calculateEloWinProbability(profA.elo, profB.elo);
    const actualA = aWon ? 1 : 0;

    // Walk-forward out-of-sample evaluation once both teams have >= 2 prior games
    if (profA.matchesPlayed >= 2 && profB.matchesPlayed >= 2) {
      evalCount += 1;
      const predictedA = expectedA >= 0.5;
      if (predictedA === aWon) evalCorrect += 1;
      brierSum += Math.pow(expectedA - actualA, 2);
      calibrationSamples.push({ rawProb: expectedA, actual: actualA });

      if (Math.abs(expectedA - 0.5) >= 0.1) {
        highConfCount += 1;
        if (predictedA === aWon) highConfCorrect += 1;
      }
    }

    // Recency-weighted K-factor
    const endedMs = new Date(m.endedAt).getTime();
    const ageDays = Math.max(0, (now - endedMs) / dayMs);
    let baseK = 22;
    if (ageDays <= 14) baseK = 36;
    else if (ageDays <= 45) baseK = 28;

    // Playoffs/Masters matches are higher-signal than casual cups
    const stakesMultiplier = m.isPlayoffs ? 1.15 : 1.0;

    // Margin of Victory multiplier (2-0 > 2-1, 3-0 > 3-2)
    const scoreDiff = Math.abs((m.scoreA ?? 0) - (m.scoreB ?? 0));
    const movMultiplier =
      scoreDiff >= 2 ? 1 + Math.min(0.4, (scoreDiff - 1) * 0.22) : 1;

    const delta = baseK * stakesMultiplier * movMultiplier * (actualA - expectedA);
    profA.elo += delta;
    profB.elo -= delta;

    profA.matchesPlayed += 1;
    profB.matchesPlayed += 1;
    if (Number.isFinite(endedMs)) {
      profA.matchTimestamps.push(endedMs);
      profB.matchTimestamps.push(endedMs);
    }

    if (m.rosterA.length >= 4) profA.lastRoster = m.rosterA;
    if (m.rosterB.length >= 4) profB.lastRoster = m.rosterB;

    if (aWon) {
      profA.wins += 1;
      profB.losses += 1;
      profA.recentResults.push("W");
      profB.recentResults.push("L");
    } else {
      profB.wins += 1;
      profA.losses += 1;
      profA.recentResults.push("L");
      profB.recentResults.push("W");
    }

    // Track real per-map wins & losses
    for (const g of m.games) {
      if (!g.mapName || !g.winnerId) continue;
      if (!profA.mapRecords[g.mapName]) {
        profA.mapRecords[g.mapName] = { wins: 0, losses: 0 };
      }
      if (!profB.mapRecords[g.mapName]) {
        profB.mapRecords[g.mapName] = { wins: 0, losses: 0 };
      }
      if (g.winnerId === m.teamAId) {
        profA.mapRecords[g.mapName].wins += 1;
        profB.mapRecords[g.mapName].losses += 1;
      } else if (g.winnerId === m.teamBId) {
        profB.mapRecords[g.mapName].wins += 1;
        profA.mapRecords[g.mapName].losses += 1;
      }
    }

    // Track direct Head-to-Head
    const key = h2hKey(m.teamAId, m.teamBId);
    const id1 = Math.min(m.teamAId, m.teamBId);
    const id2 = Math.max(m.teamAId, m.teamBId);
    const rec = h2h.get(key) ?? { id1, id2, wins1: 0, wins2: 0 };
    if (m.winnerId === id1) rec.wins1 += 1;
    else if (m.winnerId === id2) rec.wins2 += 1;
    h2h.set(key, rec);
  }

  const rawBrier =
    evalCount > 0 ? Number((brierSum / evalCount).toFixed(3)) : 0;
  const { alpha: calibrationAlpha, calibratedBrier } =
    fitTemperatureAlpha(calibrationSamples);

  return {
    profiles,
    h2h,
    totalMatchesAnalyzed: chronological.length,
    calibrationAlpha,
    backtest: {
      evaluatedMatches: evalCount,
      overallAccuracyPct:
        evalCount > 0 ? Number(((evalCorrect / evalCount) * 100).toFixed(1)) : 0,
      highConfidenceMatches: highConfCount,
      highConfidenceAccuracyPct:
        highConfCount > 0
          ? Number(((highConfCorrect / highConfCount) * 100).toFixed(1))
          : 0,
      brierScore: rawBrier,
      calibrationAlpha,
      calibratedBrierScore: calibratedBrier || rawBrier,
    },
  };
}

export interface MultiFactorPrediction {
  winProbA: number;
  winProbB: number;
  eloA: number;
  eloB: number;
  minGoodOddsA: number; // +3% EV threshold
  minGoodOddsB: number;
  recommendedSide: "A" | "B" | "SKIP";
  signalTier: "STRONG_PICK" | "LEAN_PICK" | "SKIP";
  confidence: "สูง" | "ปานกลาง" | "ต่ำ";
  usedPostVeto: boolean;
  warnings: string[];
  factors: string[];
  reason: string;
  formA: string | null;
  formB: string | null;
}

export function predictMultiFactorMatchup(params: {
  format: SeriesFormat;
  matchTier: TournamentTier;
  isPlayoffs: boolean;
  scheduledAt?: string;
  teamAId: number;
  teamAName: string;
  teamATag: string;
  teamARoster?: number[];
  teamBId: number;
  teamBName: string;
  teamBTag: string;
  teamBRoster?: number[];
  pickedMaps: string[];
  model: HistoricalRatingModel;
  dbTeamA?: { eloRating: number; mapStats: MapStatInput[] };
  dbTeamB?: { eloRating: number; mapStats: MapStatInput[] };
  vlrFirepowerA?: TeamFirepowerProfile;
  vlrFirepowerB?: TeamFirepowerProfile;
}): MultiFactorPrediction {
  const profA = params.model.profiles.get(params.teamAId);
  const profB = params.model.profiles.get(params.teamBId);
  const warnings: string[] = [];

  // 1. Resolve Elo: blend Historical Elo with DB VCT Elo if both exist
  let eloA = profA?.elo ?? TIER_BASE_ELO[params.matchTier];
  let eloB = profB?.elo ?? TIER_BASE_ELO[params.matchTier];

  if (params.dbTeamA && params.dbTeamA.mapStats.length > 0) {
    eloA = profA
      ? 0.65 * profA.elo + 0.35 * params.dbTeamA.eloRating
      : params.dbTeamA.eloRating;
  }
  if (params.dbTeamB && params.dbTeamB.mapStats.length > 0) {
    eloB = profB
      ? 0.65 * profB.elo + 0.35 * params.dbTeamB.eloRating
      : params.dbTeamB.eloRating;
  }

  // 2. Roster Stability / Stand-in Detection
  const changesA = countRosterChanges(
    profA?.lastRoster ?? [],
    params.teamARoster ?? []
  );
  const changesB = countRosterChanges(
    profB?.lastRoster ?? [],
    params.teamBRoster ?? []
  );

  if (changesA >= 2) {
    eloA = 0.75 * eloA + 0.25 * TIER_BASE_ELO[profA?.bestTier ?? params.matchTier];
    warnings.push(`⚠️ ${params.teamATag} เปลี่ยนผู้เล่น ${changesA} คนจากชุดเดิม`);
  }
  if (changesB >= 2) {
    eloB = 0.75 * eloB + 0.25 * TIER_BASE_ELO[profB?.bestTier ?? params.matchTier];
    warnings.push(`⚠️ ${params.teamBTag} เปลี่ยนผู้เล่น ${changesB} คนจากชุดเดิม`);
  }

  // 2b. Rest / Fatigue & Off-Season Rust Signal (0 API calls)
  const refTimeMs = params.scheduledAt
    ? new Date(params.scheduledAt).getTime()
    : Date.now();
  const safeRefMs = Number.isFinite(refTimeMs) ? refTimeMs : Date.now();
  const hourMs = 60 * 60 * 1000;
  const dayMs = 24 * hourMs;

  function assessScheduleCondition(
    prof: TeamRatingProfile | undefined,
    tag: string
  ): { fatigueAdj: number; isRusted: boolean; note: string | null } {
    if (!prof || prof.matchTimestamps.length === 0) {
      return { fatigueAdj: 0, isRusted: false, note: null };
    }
    const prior = prof.matchTimestamps.filter((ts) => ts <= safeRefMs);
    if (prior.length === 0) {
      return { fatigueAdj: 0, isRusted: false, note: null };
    }

    const lastTs = prior[prior.length - 1];
    const hoursSinceLast = Math.max(0, (safeRefMs - lastTs) / hourMs);
    const daysSinceLast = hoursSinceLast / 24;
    const recent20hCount = prior.filter(
      (ts) => safeRefMs - ts <= 20 * hourMs
    ).length;

    if (recent20hCount >= 2) {
      warnings.push(
        `😮‍💨 ${tag} แข่งติดกัน ${recent20hCount} แมตช์ใน 20 ชม. (อาจล้า)`
      );
      return { fatigueAdj: -0.025, isRusted: false, note: null };
    }
    if (hoursSinceLast <= 10) {
      return {
        fatigueAdj: -0.012,
        isRusted: false,
        note: `⏱️ ${tag} เพิ่งแข่งจบไม่ถึง 10 ชม.`,
      };
    }
    if (daysSinceLast >= 45) {
      warnings.push(
        `🕸️ ${tag} ห่างสนามมา ${Math.round(daysSinceLast)} วัน (อาจสนิมเกาะ)`
      );
      return { fatigueAdj: -0.015, isRusted: true, note: null };
    }
    return { fatigueAdj: 0, isRusted: false, note: null };
  }

  const condA = assessScheduleCondition(profA, params.teamATag);
  const condB = assessScheduleCondition(profB, params.teamBTag);

  if (condA.isRusted) {
    eloA = 0.88 * eloA + 0.12 * TIER_BASE_ELO[profA?.bestTier ?? params.matchTier];
  }
  if (condB.isRusted) {
    eloB = 0.88 * eloB + 0.12 * TIER_BASE_ELO[profB?.bestTier ?? params.matchTier];
  }
  const scheduleAdj = clamp(condA.fatigueAdj - condB.fatigueAdj, -0.03, 0.03);

  // 3. Post-Veto Exact Series DP OR Pre-Veto Elo + Expected Map Pool Edge
  const requiredMaps = getRequiredMapsCount(params.format);
  const hasFullVeto = params.pickedMaps.length >= requiredMaps;
  let baseProbA: number;
  let usedPostVeto = false;
  let mapPoolNote: string | null = null;

  if (hasFullVeto) {
    const perMapProbs = params.pickedMaps.slice(0, requiredMaps).map((mapName) => {
      const dbStatA = params.dbTeamA?.mapStats.find((s) => s.mapName === mapName);
      const dbStatB = params.dbTeamB?.mapStats.find((s) => s.mapName === mapName);

      const histA = profA?.mapRecords[mapName];
      const histB = profB?.mapRecords[mapName];

      const statA: MapStatInput | undefined =
        dbStatA ??
        (histA && histA.wins + histA.losses > 0
          ? {
              mapName,
              matchesPlayed: histA.wins + histA.losses,
              winRate: histA.wins / (histA.wins + histA.losses),
              attackWinRate: 0.5,
              defenseWinRate: 0.5,
              pistolWinRate: 0.5,
            }
          : undefined);

      const statB: MapStatInput | undefined =
        dbStatB ??
        (histB && histB.wins + histB.losses > 0
          ? {
              mapName,
              matchesPlayed: histB.wins + histB.losses,
              winRate: histB.wins / (histB.wins + histB.losses),
              attackWinRate: 0.5,
              defenseWinRate: 0.5,
              pistolWinRate: 0.5,
            }
          : undefined);

      return calculateMapWinProbability(statA, statB, eloA, eloB);
    });

    baseProbA = calculateSeriesWinProbability(
      params.format,
      perMapProbs,
      eloA,
      eloB
    );
    usedPostVeto = true;
  } else {
    const eloSeriesA = calculateSeriesWinProbability(
      params.format,
      [],
      eloA,
      eloB
    );
    const poolEst = estimatePreVetoMapPoolEdge(profA, profB);
    baseProbA = clamp(eloSeriesA + poolEst.adjustment, 0.08, 0.92);
    mapPoolNote = poolEst.note;
  }

  // 4. Direct Head-to-Head adjustment (capped at +/- 3.5%)
  const key = h2hKey(params.teamAId, params.teamBId);
  const h2hEntry = params.model.h2h.get(key);
  let h2hWinsA = 0;
  let h2hWinsB = 0;
  let h2hAdjustment = 0;
  if (h2hEntry) {
    h2hWinsA = params.teamAId === h2hEntry.id1 ? h2hEntry.wins1 : h2hEntry.wins2;
    h2hWinsB = params.teamAId === h2hEntry.id1 ? h2hEntry.wins2 : h2hEntry.wins1;
    const totalH2h = h2hWinsA + h2hWinsB;
    if (totalH2h > 0) {
      const h2hEdge = (h2hWinsA - h2hWinsB) / (totalH2h + 2);
      h2hAdjustment = clamp(h2hEdge * 0.06, -0.035, 0.035);
    }
  }

  // 5. Recent 5-match momentum adjustment (capped at +/- 2.5%)
  const last5A = (profA?.recentResults ?? []).slice(-5);
  const last5B = (profB?.recentResults ?? []).slice(-5);
  const w5A = last5A.filter((r) => r === "W").length;
  const l5A = last5A.length - w5A;
  const w5B = last5B.filter((r) => r === "W").length;
  const l5B = last5B.length - w5B;

  let momentumAdj = 0;
  if (last5A.length >= 2 && last5B.length >= 2) {
    const rateA = w5A / last5A.length;
    const rateB = w5B / last5B.length;
    momentumAdj = clamp((rateA - rateB) * 0.04, -0.025, 0.025);
  }

  // 5b. VLR.gg 60-day Team Firepower adjustment (Rating + ACS + KAST, capped at +/- 5.5%)
  let firepowerAdj = 0;
  const fpA = params.vlrFirepowerA;
  const fpB = params.vlrFirepowerB;
  const hasBothFirepower =
    Boolean(fpA && fpB && fpA.playerCount >= 3 && fpB.playerCount >= 3);

  if (hasBothFirepower && fpA && fpB) {
    const fpDiff = fpA.firepowerIndex - fpB.firepowerIndex;
    firepowerAdj = clamp(fpDiff * 0.35, -0.055, 0.055);
  }

  const rawCombinedProbA = clamp(
    baseProbA + h2hAdjustment + momentumAdj + firepowerAdj + scheduleAdj,
    0.06,
    0.94
  );

  // 5c. Auto-Calibration via Walk-Forward Temperature Scaling
  const winProbA = applyProbabilityCalibration(
    rawCombinedProbA,
    params.model.calibrationAlpha
  );
  const winProbB = 1 - winProbA;

  // 6. Confidence assessment (penalized if roster changed or low sample, boosted by VLR player data)
  const gamesA =
    (profA?.matchesPlayed ?? 0) +
    (params.dbTeamA?.mapStats.length ? 8 : 0) +
    (fpA && fpA.playerCount >= 3 ? 2 : 0);
  const gamesB =
    (profB?.matchesPlayed ?? 0) +
    (params.dbTeamB?.mapStats.length ? 8 : 0) +
    (fpB && fpB.playerCount >= 3 ? 2 : 0);
  const minGames = Math.min(gamesA, gamesB);
  const probGap = Math.abs(winProbA - 0.5);
  const hasRosterRisk = changesA >= 2 || changesB >= 2;

  let confidence: "สูง" | "ปานกลาง" | "ต่ำ" = "ต่ำ";
  if (
    !hasRosterRisk &&
    ((minGames >= 4 && probGap >= 0.08) || (usedPostVeto && minGames >= 3))
  ) {
    confidence = "สูง";
  } else if (minGames >= 2 || (gamesA + gamesB >= 5 && probGap >= 0.06)) {
    confidence = hasRosterRisk ? "ต่ำ" : "ปานกลาง";
  }

  // 7. Signal & Verdict (stricter threshold for low-tier non-playoff cups)
  const isLowTierCup =
    !params.isPlayoffs &&
    (params.matchTier === "c" || params.matchTier === "d");
  const pickThreshold = isLowTierCup ? 0.57 : 0.55;

  let recommendedSide: "A" | "B" | "SKIP" = "SKIP";
  let signalTier: "STRONG_PICK" | "LEAN_PICK" | "SKIP" = "SKIP";

  if (confidence !== "ต่ำ" && winProbA >= pickThreshold) {
    recommendedSide = "A";
    signalTier =
      winProbA >= 0.62 && confidence === "สูง" ? "STRONG_PICK" : "LEAN_PICK";
  } else if (confidence !== "ต่ำ" && winProbB >= pickThreshold) {
    recommendedSide = "B";
    signalTier =
      winProbB >= 0.62 && confidence === "สูง" ? "STRONG_PICK" : "LEAN_PICK";
  } else if (
    confidence === "ต่ำ" &&
    !hasRosterRisk &&
    Math.max(winProbA, winProbB) >= 0.62
  ) {
    recommendedSide = winProbA >= winProbB ? "A" : "B";
    signalTier = "LEAN_PICK";
  }

  // 8. Human-readable Thai factors & reason
  const factors: string[] = [];
  const eloDiff = Math.round(eloA - eloB);
  factors.push(
    `Elo ${Math.round(eloA)} vs ${Math.round(eloB)} (${eloDiff >= 0 ? "+" : ""}${eloDiff})`
  );

  if (params.isPlayoffs) {
    factors.push("🏆 Playoffs");
  }
  if (profA?.bestTier && profB?.bestTier && profA.bestTier !== profB.bestTier) {
    factors.push(
      `${getTierLabel(profA.bestTier)} vs ${getTierLabel(profB.bestTier)}`
    );
  }
  if (h2hWinsA + h2hWinsB > 0) {
    factors.push(
      `H2H: ${params.teamATag} ${h2hWinsA}-${h2hWinsB} ${params.teamBTag}`
    );
  }
  if (usedPostVeto) {
    factors.push(
      `Post-Veto: ${params.pickedMaps.slice(0, requiredMaps).join(" / ")}`
    );
  } else if (mapPoolNote) {
    factors.push(mapPoolNote);
  }
  if (hasBothFirepower && fpA && fpB) {
    factors.push(
      `🔥 VLR Firepower: ${params.teamATag} (R ${fpA.avgRating} · ACS ${fpA.avgAcs}) vs ${params.teamBTag} (R ${fpB.avgRating} · ACS ${fpB.avgAcs})`
    );
  }
  if (condA.note) factors.push(condA.note);
  if (condB.note) factors.push(condB.note);

  const formA = last5A.length > 0 ? `5 นัดล่าสุด ${w5A}W-${l5A}L` : null;
  const formB = last5B.length > 0 ? `5 นัดล่าสุด ${w5B}W-${l5B}L` : null;

  let reason = "";
  if (recommendedSide === "SKIP") {
    if (hasRosterRisk) {
      reason = "มีการเปลี่ยนผู้เล่นหลายตำแหน่ง ความเสี่ยงสูง แนะนำข้าม";
    } else if (minGames < 2) {
      reason = "ข้อมูลแข่งย้อนหลังของทั้ง 2 ทีมยังน้อยเกินไป แนะนำข้ามคู่นี้";
    } else {
      reason = `สูสีมาก (Elo ต่างกันแค่ ${Math.abs(eloDiff)}) โอกาสออกได้ทั้ง 2 ฝั่ง แนะนำข้าม`;
    }
  } else {
    const pickedName =
      recommendedSide === "A" ? params.teamAName : params.teamBName;
    const parts: string[] = [];
    parts.push(`${pickedName} เหนือกว่าด้วย Historical Elo +${Math.abs(eloDiff)}`);
    if (usedPostVeto) parts.push("รวมคำนวณแผนที่หลัง Veto แล้ว");
    if (params.isPlayoffs) parts.push("แมตช์ Playoffs");
    if (h2hWinsA + h2hWinsB > 0) parts.push(`H2H ${h2hWinsA}-${h2hWinsB}`);
    reason = parts.join(" · ");
  }

  return {
    winProbA,
    winProbB,
    eloA: Math.round(eloA),
    eloB: Math.round(eloB),
    minGoodOddsA: Number(((1 / winProbA) * 1.03).toFixed(2)),
    minGoodOddsB: Number(((1 / winProbB) * 1.03).toFixed(2)),
    recommendedSide,
    signalTier,
    confidence,
    usedPostVeto,
    warnings,
    factors,
    reason,
    formA,
    formB,
  };
}
