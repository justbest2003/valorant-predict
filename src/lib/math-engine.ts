export type SeriesFormat = "BO1" | "BO3" | "BO5";

export type ConfidenceLevel = "LOW" | "MEDIUM" | "HIGH";

export interface MapStatInput {
  mapName: string;
  matchesPlayed: number;
  winRate: number; // 0..1
  attackWinRate: number; // 0..1
  defenseWinRate: number; // 0..1
  pistolWinRate: number; // 0..1
}

export interface ConfidenceAssessment {
  level: ConfidenceLevel;
  score: number; // 0..100
  sampleSize: number;
}

export interface SideEvaluation {
  modelProb: number;
  impliedProb: number;
  fairOdds: number;
  evPercent: number;
  isPositiveEv: boolean;
  quarterKellyFraction: number;
  suggestedStake: number;
}

export interface PaperBetRecord {
  bookmakerOdds: number;
  closingOdds: number | null;
  suggestedStake: number;
  result: "PENDING" | "WIN" | "LOSS";
}

export interface PaperTradingSummary {
  totalBets: number;
  settledBets: number;
  pendingBets: number;
  wins: number;
  losses: number;
  winRate: number; // 0..100
  totalStaked: number;
  netProfit: number;
  totalSimulatedRoi: number; // percentage
  averageClv: number | null; // percentage, null if no closing odds logged
  clvCount: number;
}

export const ACTIVE_VALORANT_MAPS = [
  "Ascent",
  "Bind",
  "Haven",
  "Lotus",
  "Sunset",
  "Abyss",
  "Pearl",
] as const;

export function getRequiredMapsCount(format: SeriesFormat): number {
  switch (format) {
    case "BO1":
      return 1;
    case "BO3":
      return 3;
    case "BO5":
      return 5;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Implied Probability from decimal odds: 1 / decimalOdds
 */
export function calculateImpliedProbability(decimalOdds: number): number {
  if (!Number.isFinite(decimalOdds) || decimalOdds <= 1) {
    return 0;
  }
  return 1 / decimalOdds;
}

/**
 * Multiplicative No-Vig (Devigged) Fair Probabilities from a 2-way market
 * (e.g. Pinnacle moneyline). Removes bookmaker overround to expose true
 * sharp market consensus.
 */
export function calculateNoVigProbabilities(
  oddsA: number,
  oddsB: number
): { probA: number; probB: number; overroundPct: number } | null {
  if (
    !Number.isFinite(oddsA) ||
    !Number.isFinite(oddsB) ||
    oddsA <= 1 ||
    oddsB <= 1
  ) {
    return null;
  }
  const rawA = 1 / oddsA;
  const rawB = 1 / oddsB;
  const total = rawA + rawB;
  if (total <= 0) return null;

  return {
    probA: rawA / total,
    probB: rawB / total,
    overroundPct: (total - 1) * 100,
  };
}

/**
 * Expected Value (EV%): ((modelProb * decimalOdds) - 1) * 100
 */
export function calculateEvPercent(
  modelProb: number,
  decimalOdds: number
): number {
  if (
    !Number.isFinite(modelProb) ||
    !Number.isFinite(decimalOdds) ||
    modelProb <= 0 ||
    modelProb >= 1 ||
    decimalOdds <= 1
  ) {
    return 0;
  }
  return (modelProb * decimalOdds - 1) * 100;
}

/**
 * Fair Decimal Odds from model probability: 1 / modelProb
 */
export function calculateFairOdds(modelProb: number): number {
  if (!Number.isFinite(modelProb) || modelProb <= 0) {
    return 0;
  }
  return 1 / clamp(modelProb, 0.001, 0.999);
}

/**
 * Quarter Kelly Criterion fraction:
 *   0.25 * (((b * p) - q) / b)
 * where b = decimalOdds - 1, p = modelProb, q = 1 - p.
 * Clamped to 0 if negative.
 */
export function calculateQuarterKellyFraction(
  modelProb: number,
  decimalOdds: number
): number {
  if (
    !Number.isFinite(modelProb) ||
    !Number.isFinite(decimalOdds) ||
    decimalOdds <= 1 ||
    modelProb <= 0 ||
    modelProb >= 1
  ) {
    return 0;
  }

  const b = decimalOdds - 1;
  const p = modelProb;
  const q = 1 - p;
  const fullKelly = (b * p - q) / b;

  return Math.max(0, 0.25 * fullKelly);
}

/**
 * Quarter Kelly recommended stake in bankroll currency units.
 */
export function calculateQuarterKellyStake(
  modelProb: number,
  decimalOdds: number,
  bankroll: number
): number {
  if (!Number.isFinite(bankroll) || bankroll <= 0) {
    return 0;
  }
  const fraction = calculateQuarterKellyFraction(modelProb, decimalOdds);
  return Math.max(0, fraction * bankroll);
}

/**
 * Closing Line Value (CLV%): ((bookmakerOdds / closingOdds) - 1) * 100
 */
export function calculateClvPercent(
  bookmakerOdds: number,
  closingOdds: number
): number {
  if (
    !Number.isFinite(bookmakerOdds) ||
    !Number.isFinite(closingOdds) ||
    bookmakerOdds <= 1 ||
    closingOdds <= 1
  ) {
    return 0;
  }
  return (bookmakerOdds / closingOdds - 1) * 100;
}

/**
 * Standard Elo single-map win probability for Team A vs Team B.
 */
export function calculateEloWinProbability(eloA: number, eloB: number): number {
  if (!Number.isFinite(eloA) || !Number.isFinite(eloB)) {
    return 0.5;
  }
  return 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
}

/**
 * Head-to-head single-map win probability for Team A on a specific map.
 * Uses Log5 on composite map strength (win rate + attack/defense/pistol edge),
 * shrunk smoothly toward the Elo prior according to sample size.
 */
export function calculateMapWinProbability(
  statA: MapStatInput | undefined,
  statB: MapStatInput | undefined,
  eloA: number,
  eloB: number
): number {
  const eloPrior = calculateEloWinProbability(eloA, eloB);

  if (!statA || !statB) {
    return clamp(eloPrior, 0.05, 0.95);
  }

  const strengthA = clamp(
    0.7 * statA.winRate +
      0.12 * statA.attackWinRate +
      0.12 * statA.defenseWinRate +
      0.06 * statA.pistolWinRate,
    0.05,
    0.95
  );

  const strengthB = clamp(
    0.7 * statB.winRate +
      0.12 * statB.attackWinRate +
      0.12 * statB.defenseWinRate +
      0.06 * statB.pistolWinRate,
    0.05,
    0.95
  );

  // Log5 head-to-head probability
  const num = strengthA * (1 - strengthB);
  const den = num + strengthB * (1 - strengthA);
  const mapLog5 = den > 0 ? num / den : 0.5;

  // Bayesian shrinkage toward Elo prior based on minimum sample size
  const effectiveSample = Math.min(statA.matchesPlayed, statB.matchesPlayed);
  const mapWeight = effectiveSample / (effectiveSample + 8);

  const blended = mapWeight * mapLog5 + (1 - mapWeight) * eloPrior;
  return clamp(blended, 0.05, 0.95);
}

/**
 * Exact Series Win Probability Calculator (BO1 / BO3 / BO5).
 *
 * - If `mapWinProbs` has the required number of maps (1, 3, or 5), computes
 *   the exact probability of Team A winning the series across those maps
 *   using dynamic programming over map outcomes:
 *     - BO1: p1
 *     - BO3: p1*p2 + p1*(1-p2)*p3 + (1-p1)*p2*p3
 *     - BO5: exact probability of winning at least 3 of 5 maps (3-0, 3-1, 3-2)
 * - Fallback: when `mapWinProbs` is empty/incomplete, uses the Elo-derived
 *   single-map probability across all maps in the series.
 */
export function calculateSeriesWinProbability(
  format: SeriesFormat,
  mapWinProbs?: number[],
  fallbackEloA = 1500,
  fallbackEloB = 1500
): number {
  const requiredMaps = getRequiredMapsCount(format);
  const mapsToWin = Math.ceil(requiredMaps / 2);

  let probs: number[];
  if (mapWinProbs && mapWinProbs.length >= requiredMaps) {
    probs = mapWinProbs
      .slice(0, requiredMaps)
      .map((p) => clamp(p, 0.001, 0.999));
  } else {
    const eloSingleMapProb = clamp(
      calculateEloWinProbability(fallbackEloA, fallbackEloB),
      0.001,
      0.999
    );
    probs = Array.from({ length: requiredMaps }, () => eloSingleMapProb);
  }

  // Exact DP: dp[w] = probability of having won `w` maps so far
  let dp = new Array<number>(requiredMaps + 1).fill(0);
  dp[0] = 1;

  for (const p of probs) {
    const next = new Array<number>(requiredMaps + 1).fill(0);
    for (let w = 0; w < requiredMaps; w++) {
      if (dp[w] === 0) continue;
      next[w + 1] += dp[w] * p;
      next[w] += dp[w] * (1 - p);
    }
    dp = next;
  }

  let seriesWinProb = 0;
  for (let w = mapsToWin; w <= requiredMaps; w++) {
    seriesWinProb += dp[w];
  }

  return clamp(seriesWinProb, 0.001, 0.999);
}

/**
 * Confidence level derived from combined map sample size.
 */
export function calculateConfidenceLevel(
  totalSampleMatches: number
): ConfidenceAssessment {
  const sampleSize = Math.max(0, Math.round(totalSampleMatches));
  const score = Math.round(clamp((sampleSize / 80) * 100, 15, 98));

  if (sampleSize >= 50) {
    return { level: "HIGH", score, sampleSize };
  }
  if (sampleSize >= 24) {
    return { level: "MEDIUM", score, sampleSize };
  }
  return { level: "LOW", score, sampleSize };
}

/**
 * Complete +EV & Kelly evaluation for one side of a match.
 */
export function evaluateMatchSide(
  modelProb: number,
  decimalOdds: number,
  bankroll: number
): SideEvaluation {
  const impliedProb = calculateImpliedProbability(decimalOdds);
  const fairOdds = calculateFairOdds(modelProb);
  const evPercent = calculateEvPercent(modelProb, decimalOdds);
  const quarterKellyFraction = calculateQuarterKellyFraction(
    modelProb,
    decimalOdds
  );
  const suggestedStake = calculateQuarterKellyStake(
    modelProb,
    decimalOdds,
    bankroll
  );

  return {
    modelProb,
    impliedProb,
    fairOdds,
    evPercent,
    isPositiveEv: evPercent > 0,
    quarterKellyFraction,
    suggestedStake,
  };
}

/**
 * Aggregate ROI, Win Rate, and Average CLV% across logged paper bets.
 */
export function calculatePaperTradingSummary(
  bets: PaperBetRecord[]
): PaperTradingSummary {
  let wins = 0;
  let losses = 0;
  let pendingBets = 0;
  let totalStaked = 0;
  let netProfit = 0;
  let clvSum = 0;
  let clvCount = 0;

  for (const bet of bets) {
    if (bet.closingOdds && bet.closingOdds > 1 && bet.bookmakerOdds > 1) {
      clvSum += calculateClvPercent(bet.bookmakerOdds, bet.closingOdds);
      clvCount += 1;
    }

    if (bet.result === "PENDING") {
      pendingBets += 1;
      continue;
    }

    totalStaked += bet.suggestedStake;
    if (bet.result === "WIN") {
      wins += 1;
      netProfit += bet.suggestedStake * (bet.bookmakerOdds - 1);
    } else if (bet.result === "LOSS") {
      losses += 1;
      netProfit -= bet.suggestedStake;
    }
  }

  const settledBets = wins + losses;
  const winRate = settledBets > 0 ? (wins / settledBets) * 100 : 0;
  const totalSimulatedRoi =
    totalStaked > 0 ? (netProfit / totalStaked) * 100 : 0;
  const averageClv = clvCount > 0 ? clvSum / clvCount : null;

  return {
    totalBets: bets.length,
    settledBets,
    pendingBets,
    wins,
    losses,
    winRate,
    totalStaked,
    netProfit,
    totalSimulatedRoi,
    averageClv,
    clvCount,
  };
}
