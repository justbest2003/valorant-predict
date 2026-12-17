"use client";

import {
  calculateConfidenceLevel,
  calculateSeriesWinProbability,
  evaluateMatchSide,
  type SeriesFormat,
  type SideEvaluation,
} from "@/lib/math-engine";
import type { TeamDTO } from "@/types/analytics";

interface PreMatchCalculatorProps {
  teamA: TeamDTO;
  teamB: TeamDTO;
  format: SeriesFormat;
  oddsA: number;
  oddsB: number;
  bankroll: number;
  loggingTeamId: string | null;
  onLogPaperBet: (params: {
    selectedTeamId: string;
    modelProb: number;
    bookmakerOdds: number;
    modeLabel: string;
  }) => Promise<void>;
}

function SideEvalCard({
  team,
  opponent,
  accent,
  bookmakerOdds,
  evaluation,
  confidenceLevel,
  confidenceSample,
  isLogging,
  onLog,
}: {
  team: TeamDTO;
  opponent: TeamDTO;
  accent: "cyan" | "rose";
  bookmakerOdds: number;
  evaluation: SideEvaluation;
  confidenceLevel: "HIGH" | "MEDIUM" | "LOW";
  confidenceSample: number;
  isLogging: boolean;
  onLog: () => void;
}) {
  const edgePct = (evaluation.modelProb - evaluation.impliedProb) * 100;
  const accentBorder =
    accent === "cyan" ? "border-cyan-500/40" : "border-rose-500/40";
  const accentText = accent === "cyan" ? "text-cyan-400" : "text-rose-400";

  return (
    <div
      className={`card bg-base-200/90 border ${
        evaluation.isPositiveEv ? "border-emerald-500/60" : accentBorder
      } shadow-xl`}
    >
      <div className="card-body p-5 gap-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className={`font-mono font-bold text-lg ${accentText}`}>
                {team.tag}
              </span>
              <span className="text-base font-semibold text-slate-100">
                {team.name}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {team.region} · Elo{" "}
              <span className="font-mono text-slate-200">
                {Math.round(team.eloRating)}
              </span>{" "}
              (
              {team.eloRating - opponent.eloRating >= 0 ? "+" : ""}
              {Math.round(team.eloRating - opponent.eloRating)} vs{" "}
              {opponent.tag})
            </p>
          </div>

          <div
            className={`badge badge-lg font-mono font-bold px-3 py-3 ${
              evaluation.isPositiveEv
                ? "badge-success text-slate-950"
                : "badge-error badge-outline"
            }`}
          >
            {evaluation.isPositiveEv ? "+EV" : "-EV"}{" "}
            {evaluation.evPercent >= 0 ? "+" : ""}
            {evaluation.evPercent.toFixed(2)}%
          </div>
        </div>

        {/* Core Metrics Grid */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-base-300/80 rounded-lg p-3 border border-slate-800">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Model Win %
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-100 mt-0.5">
              {(evaluation.modelProb * 100).toFixed(1)}%
            </div>
            <div className="text-xs text-slate-400 mt-1">
              Fair Odds:{" "}
              <span className="font-mono text-slate-200">
                {evaluation.fairOdds.toFixed(2)}
              </span>
            </div>
          </div>

          <div className="bg-base-300/80 rounded-lg p-3 border border-slate-800">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Implied Prob
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-100 mt-0.5">
              {(evaluation.impliedProb * 100).toFixed(1)}%
            </div>
            <div className="text-xs text-slate-400 mt-1">
              Edge:{" "}
              <span
                className={`font-mono font-semibold ${
                  edgePct > 0 ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {edgePct >= 0 ? "+" : ""}
                {edgePct.toFixed(1)}%
              </span>
            </div>
          </div>
        </div>

        {/* Kelly & Confidence Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/70 rounded-lg px-3.5 py-2.5 border border-slate-800">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Quarter Kelly Stake
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-emerald-400">
              ${evaluation.suggestedStake.toFixed(2)}
              <span className="text-xs font-normal text-slate-400 ml-1.5">
                ({(evaluation.quarterKellyFraction * 100).toFixed(2)}% BR)
              </span>
            </div>
          </div>

          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Confidence
            </div>
            <div className="flex items-center gap-1.5 justify-end mt-0.5">
              <span
                className={`badge badge-xs ${
                  confidenceLevel === "HIGH"
                    ? "badge-success"
                    : confidenceLevel === "MEDIUM"
                      ? "badge-warning"
                      : "badge-ghost"
                }`}
              >
                {confidenceLevel}
              </span>
              <span className="text-xs text-slate-400 font-mono">
                {confidenceSample} maps
              </span>
            </div>
          </div>
        </div>

        {/* Action Button */}
        <button
          type="button"
          disabled={isLogging || bookmakerOdds <= 1}
          onClick={onLog}
          className={`btn btn-sm w-full font-semibold ${
            evaluation.isPositiveEv
              ? "btn-success text-slate-950"
              : "btn-outline border-slate-700 text-slate-300 hover:bg-slate-800"
          }`}
        >
          {isLogging ? (
            <span className="loading loading-spinner loading-xs" />
          ) : (
            `Log Paper Bet — ${team.tag} @ ${bookmakerOdds.toFixed(2)}`
          )}
        </button>
      </div>
    </div>
  );
}

export function PreMatchCalculator({
  teamA,
  teamB,
  format,
  oddsA,
  oddsB,
  bankroll,
  loggingTeamId,
  onLogPaperBet,
}: PreMatchCalculatorProps) {
  const probA = calculateSeriesWinProbability(
    format,
    [],
    teamA.eloRating,
    teamB.eloRating
  );
  const probB = 1 - probA;

  const evalA = evaluateMatchSide(probA, oddsA, bankroll);
  const evalB = evaluateMatchSide(probB, oddsB, bankroll);

  const sampleA = teamA.mapStats.reduce((sum, s) => sum + s.matchesPlayed, 0);
  const sampleB = teamB.mapStats.reduce((sum, s) => sum + s.matchesPlayed, 0);
  const confidence = calculateConfidenceLevel(Math.min(sampleA, sampleB));

  const overroundPct =
    evalA.impliedProb > 0 && evalB.impliedProb > 0
      ? (evalA.impliedProb + evalB.impliedProb - 1) * 100
      : 0;

  return (
    <div className="space-y-4">
      {/* Probability Split Header */}
      <div className="card bg-base-200/80 border border-slate-800">
        <div className="card-body p-4 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-400">
              Pre-Match Model:{" "}
              <strong className="text-slate-200">
                Elo Series Projection ({format})
              </strong>
            </span>
            <span className="font-mono text-slate-400">
              Market Vig:{" "}
              <span className="text-amber-400">
                {overroundPct >= 0 ? "+" : ""}
                {overroundPct.toFixed(2)}%
              </span>
            </span>
          </div>

          <div className="flex items-center justify-between text-sm font-mono font-bold">
            <span className="text-cyan-400">
              {teamA.tag} {(probA * 100).toFixed(1)}%
            </span>
            <span className="text-xs font-sans font-normal text-slate-500">
              vs
            </span>
            <span className="text-rose-400">
              {(probB * 100).toFixed(1)}% {teamB.tag}
            </span>
          </div>

          <div className="w-full h-3 rounded-full overflow-hidden flex bg-slate-800">
            <div
              className="bg-cyan-500 transition-all duration-300"
              style={{ width: `${(probA * 100).toFixed(1)}%` }}
            />
            <div
              className="bg-rose-500 transition-all duration-300"
              style={{ width: `${(probB * 100).toFixed(1)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Side-by-side Team Evaluation Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SideEvalCard
          team={teamA}
          opponent={teamB}
          accent="cyan"
          bookmakerOdds={oddsA}
          evaluation={evalA}
          confidenceLevel={confidence.level}
          confidenceSample={confidence.sampleSize}
          isLogging={loggingTeamId === teamA.id}
          onLog={() =>
            onLogPaperBet({
              selectedTeamId: teamA.id,
              modelProb: probA,
              bookmakerOdds: oddsA,
              modeLabel: `Pre-Match ${format}`,
            })
          }
        />

        <SideEvalCard
          team={teamB}
          opponent={teamA}
          accent="rose"
          bookmakerOdds={oddsB}
          evaluation={evalB}
          confidenceLevel={confidence.level}
          confidenceSample={confidence.sampleSize}
          isLogging={loggingTeamId === teamB.id}
          onLog={() =>
            onLogPaperBet({
              selectedTeamId: teamB.id,
              modelProb: probB,
              bookmakerOdds: oddsB,
              modeLabel: `Pre-Match ${format}`,
            })
          }
        />
      </div>
    </div>
  );
}
