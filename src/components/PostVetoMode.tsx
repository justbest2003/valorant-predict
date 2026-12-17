"use client";

import { useMemo, useState } from "react";
import {
  ACTIVE_VALORANT_MAPS,
  calculateConfidenceLevel,
  calculateMapWinProbability,
  calculateSeriesWinProbability,
  evaluateMatchSide,
  getRequiredMapsCount,
  type SeriesFormat,
} from "@/lib/math-engine";
import type { TeamDTO, TeamMapStatDTO } from "@/types/analytics";

interface PostVetoModeProps {
  teamA: TeamDTO;
  teamB: TeamDTO;
  format: SeriesFormat;
  oddsA: number;
  oddsB: number;
  bankroll: number;
  selectedMaps: string[];
  onSelectedMapsChange: (maps: string[]) => void;
  loggingTeamId: string | null;
  onLogPaperBet: (params: {
    selectedTeamId: string;
    modelProb: number;
    bookmakerOdds: number;
    modeLabel: string;
  }) => Promise<void>;
}

function getSlotLabel(index: number, total: number): string {
  if (total === 1) return "Decider Map";
  if (index === total - 1) return `Map ${index + 1} (Decider)`;
  return `Map ${index + 1} (${index % 2 === 0 ? "Team A Pick" : "Team B Pick"})`;
}

export function PostVetoMode({
  teamA,
  teamB,
  format,
  oddsA,
  oddsB,
  bankroll,
  selectedMaps,
  onSelectedMapsChange,
  loggingTeamId,
  onLogPaperBet,
}: PostVetoModeProps) {
  const [showAllMapsInChart, setShowAllMapsInChart] = useState(false);

  const requiredMaps = getRequiredMapsCount(format);
  const activeSelection = selectedMaps.slice(0, requiredMaps);
  const isVetoComplete =
    activeSelection.length === requiredMaps &&
    activeSelection.every((m) => m.length > 0);

  const mapStatsA = useMemo(
    () => new Map<string, TeamMapStatDTO>(teamA.mapStats.map((s) => [s.mapName, s])),
    [teamA.mapStats]
  );
  const mapStatsB = useMemo(
    () => new Map<string, TeamMapStatDTO>(teamB.mapStats.map((s) => [s.mapName, s])),
    [teamB.mapStats]
  );

  const perMapDetails = useMemo(() => {
    return activeSelection.map((mapName) => {
      const statA = mapStatsA.get(mapName);
      const statB = mapStatsB.get(mapName);
      const probA = calculateMapWinProbability(
        statA,
        statB,
        teamA.eloRating,
        teamB.eloRating
      );
      return {
        mapName,
        statA,
        statB,
        probA,
        probB: 1 - probA,
      };
    });
  }, [activeSelection, mapStatsA, mapStatsB, teamA.eloRating, teamB.eloRating]);

  const preMatchProbA = calculateSeriesWinProbability(
    format,
    [],
    teamA.eloRating,
    teamB.eloRating
  );

  const postVetoProbA = isVetoComplete
    ? calculateSeriesWinProbability(
        format,
        perMapDetails.map((d) => d.probA),
        teamA.eloRating,
        teamB.eloRating
      )
    : preMatchProbA;

  const postVetoProbB = 1 - postVetoProbA;
  const shiftA = (postVetoProbA - preMatchProbA) * 100;

  const evalA = evaluateMatchSide(postVetoProbA, oddsA, bankroll);
  const evalB = evaluateMatchSide(postVetoProbB, oddsB, bankroll);

  const vetoSampleSize = perMapDetails.reduce(
    (sum, d) =>
      sum +
      Math.min(d.statA?.matchesPlayed ?? 0, d.statB?.matchesPlayed ?? 0),
    0
  );
  const confidence = calculateConfidenceLevel(vetoSampleSize * 2);

  function handleToggleMap(mapName: string) {
    if (activeSelection.includes(mapName)) {
      onSelectedMapsChange(activeSelection.filter((m) => m !== mapName));
      return;
    }
    if (activeSelection.length < requiredMaps) {
      onSelectedMapsChange([...activeSelection, mapName]);
    }
  }

  function handleSlotChange(slotIndex: number, mapName: string) {
    const next = [...activeSelection];
    while (next.length < requiredMaps) next.push("");
    next[slotIndex] = mapName;
    onSelectedMapsChange(next.filter(Boolean));
  }

  function handleAutoSelectDefault() {
    onSelectedMapsChange(ACTIVE_VALORANT_MAPS.slice(0, requiredMaps));
  }

  const chartMaps =
    showAllMapsInChart || activeSelection.length === 0
      ? [...ACTIVE_VALORANT_MAPS]
      : activeSelection;

  return (
    <div className="space-y-4">
      {/* Veto Picker Card */}
      <div className="card bg-base-200/80 border border-slate-800 shadow-xl">
        <div className="card-body p-4 sm:p-5 gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
                Post-Veto Map Pool ({activeSelection.length}/{requiredMaps}{" "}
                Selected for {format})
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Pick the exact maps in series order to compute exact BO1/BO3/BO5
                series probability from team map statistics.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAutoSelectDefault}
                className="btn btn-xs btn-outline border-slate-700 text-slate-300"
              >
                Auto-Fill {requiredMaps} Maps
              </button>
              <button
                type="button"
                onClick={() => onSelectedMapsChange([])}
                className="btn btn-xs btn-ghost text-slate-400"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Quick-Toggle Map Pills */}
          <div className="flex flex-wrap gap-2">
            {ACTIVE_VALORANT_MAPS.map((mapName) => {
              const selectedIdx = activeSelection.indexOf(mapName);
              const isSelected = selectedIdx !== -1;
              const isDisabled =
                !isSelected && activeSelection.length >= requiredMaps;
              return (
                <button
                  key={mapName}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => handleToggleMap(mapName)}
                  className={`btn btn-sm font-mono ${
                    isSelected
                      ? "btn-primary text-white"
                      : "bg-base-300 border-slate-700 text-slate-300 hover:border-cyan-400"
                  }`}
                >
                  {isSelected && (
                    <span className="badge badge-xs bg-slate-950/60 border-0 text-white mr-1">
                      M{selectedIdx + 1}
                    </span>
                  )}
                  {mapName}
                </button>
              );
            })}
          </div>

          {/* Per-Slot Order Breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {Array.from({ length: requiredMaps }).map((_, idx) => {
              const currentMap = activeSelection[idx] ?? "";
              const detail = perMapDetails[idx];
              return (
                <div
                  key={idx}
                  className="bg-base-300/80 border border-slate-800 rounded-lg p-3 flex flex-col gap-2"
                >
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">
                    {getSlotLabel(idx, requiredMaps)}
                  </span>
                  <select
                    className="select select-xs select-bordered bg-slate-900 border-slate-700 w-full"
                    value={currentMap}
                    onChange={(e) => handleSlotChange(idx, e.target.value)}
                  >
                    <option value="">-- Select Map --</option>
                    {ACTIVE_VALORANT_MAPS.map((m) => (
                      <option
                        key={m}
                        value={m}
                        disabled={
                          activeSelection.includes(m) && currentMap !== m
                        }
                      >
                        {m}
                      </option>
                    ))}
                  </select>

                  {detail ? (
                    <div className="text-xs font-mono flex items-center justify-between pt-1 border-t border-slate-800">
                      <span className="text-cyan-400">
                        {teamA.tag} {(detail.probA * 100).toFixed(0)}%
                      </span>
                      <span className="text-rose-400">
                        {(detail.probB * 100).toFixed(0)}% {teamB.tag}
                      </span>
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-800">
                      Awaiting veto...
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Series Recalculation Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[
          {
            team: teamA,
            evalData: evalA,
            odds: oddsA,
            shift: shiftA,
            accent: "cyan" as const,
          },
          {
            team: teamB,
            evalData: evalB,
            odds: oddsB,
            shift: -shiftA,
            accent: "rose" as const,
          },
        ].map(({ team, evalData, odds, shift, accent }) => (
          <div
            key={team.id}
            className={`card bg-base-200/90 border ${
              evalData.isPositiveEv
                ? "border-emerald-500/60"
                : accent === "cyan"
                  ? "border-cyan-500/30"
                  : "border-rose-500/30"
            } shadow-xl`}
          >
            <div className="card-body p-4 sm:p-5 gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span
                    className={`font-mono font-bold text-base ${
                      accent === "cyan" ? "text-cyan-400" : "text-rose-400"
                    }`}
                  >
                    {team.tag}
                  </span>{" "}
                  <span className="font-semibold text-slate-100">
                    {team.name}
                  </span>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {isVetoComplete ? (
                      <>
                        Post-Veto Shift vs Elo:{" "}
                        <span
                          className={`font-mono font-semibold ${
                            shift >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {shift >= 0 ? "+" : ""}
                          {shift.toFixed(1)}%
                        </span>
                      </>
                    ) : (
                      "Using Elo fallback until all maps are selected"
                    )}
                  </div>
                </div>

                <div
                  className={`badge badge-lg font-mono font-bold px-3 py-3 ${
                    evalData.isPositiveEv
                      ? "badge-success text-slate-950"
                      : "badge-error badge-outline"
                  }`}
                >
                  {evalData.isPositiveEv ? "+EV" : "-EV"}{" "}
                  {evalData.evPercent >= 0 ? "+" : ""}
                  {evalData.evPercent.toFixed(2)}%
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-base-300/80 rounded-lg p-2.5 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">
                    Series Win %
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-100">
                    {(evalData.modelProb * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="bg-base-300/80 rounded-lg p-2.5 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">
                    Fair Odds
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-100">
                    {evalData.fairOdds.toFixed(2)}
                  </div>
                </div>
                <div className="bg-base-300/80 rounded-lg p-2.5 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">
                    1/4 Kelly Stake
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-emerald-400">
                    ${evalData.suggestedStake.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>
                  Confidence:{" "}
                  <strong className="text-slate-200">{confidence.level}</strong>{" "}
                  ({vetoSampleSize} min-side maps)
                </span>
                <span>
                  Implied: {(evalData.impliedProb * 100).toFixed(1)}%
                </span>
              </div>

              <button
                type="button"
                disabled={loggingTeamId === team.id || odds <= 1}
                onClick={() =>
                  onLogPaperBet({
                    selectedTeamId: team.id,
                    modelProb: evalData.modelProb,
                    bookmakerOdds: odds,
                    modeLabel: isVetoComplete
                      ? `Post-Veto (${activeSelection.join("/")})`
                      : `Pre-Veto Fallback ${format}`,
                  })
                }
                className={`btn btn-sm w-full font-semibold ${
                  evalData.isPositiveEv
                    ? "btn-success text-slate-950"
                    : "btn-outline border-slate-700 text-slate-300 hover:bg-slate-800"
                }`}
              >
                {loggingTeamId === team.id ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  `Log Paper Bet — ${team.tag} @ ${odds.toFixed(2)}`
                )}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Side-by-Side Map Win-Rate Comparison Bar Chart */}
      <div className="card bg-base-200/80 border border-slate-800 shadow-xl">
        <div className="card-body p-4 sm:p-5 gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
                Side-by-Side Map Win-Rate Comparison
              </h3>
              <div className="flex items-center gap-4 text-xs mt-1">
                <span className="flex items-center gap-1.5 text-cyan-400 font-mono">
                  <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500 inline-block" />
                  {teamA.tag} ({teamA.name})
                </span>
                <span className="flex items-center gap-1.5 text-rose-400 font-mono">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
                  {teamB.tag} ({teamB.name})
                </span>
              </div>
            </div>

            {activeSelection.length > 0 && (
              <label className="label cursor-pointer gap-2 py-0">
                <span className="label-text text-xs text-slate-400">
                  Show full 7-map pool
                </span>
                <input
                  type="checkbox"
                  className="toggle toggle-xs toggle-primary"
                  checked={showAllMapsInChart}
                  onChange={(e) => setShowAllMapsInChart(e.target.checked)}
                />
              </label>
            )}
          </div>

          <div className="space-y-3">
            {chartMaps.map((mapName) => {
              const sA = mapStatsA.get(mapName);
              const sB = mapStatsB.get(mapName);
              const wrA = (sA?.winRate ?? 0.5) * 100;
              const wrB = (sB?.winRate ?? 0.5) * 100;
              const isPicked = activeSelection.includes(mapName);

              return (
                <div
                  key={mapName}
                  className={`rounded-lg p-3 border ${
                    isPicked
                      ? "bg-slate-900/90 border-primary/50"
                      : "bg-base-300/50 border-slate-800/80"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm text-slate-100">
                        {mapName}
                      </span>
                      {isPicked && (
                        <span className="badge badge-xs badge-primary font-mono">
                          PICKED M{activeSelection.indexOf(mapName) + 1}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 flex flex-wrap gap-3">
                      <span>
                        {teamA.tag}: {sA?.matchesPlayed ?? 0}g · ATK{" "}
                        {((sA?.attackWinRate ?? 0) * 100).toFixed(0)}% / DEF{" "}
                        {((sA?.defenseWinRate ?? 0) * 100).toFixed(0)}% · PISTOL{" "}
                        {((sA?.pistolWinRate ?? 0) * 100).toFixed(0)}%
                      </span>
                      <span className="text-slate-600">|</span>
                      <span>
                        {teamB.tag}: {sB?.matchesPlayed ?? 0}g · ATK{" "}
                        {((sB?.attackWinRate ?? 0) * 100).toFixed(0)}% / DEF{" "}
                        {((sB?.defenseWinRate ?? 0) * 100).toFixed(0)}% · PISTOL{" "}
                        {((sB?.pistolWinRate ?? 0) * 100).toFixed(0)}%
                      </span>
                    </div>
                  </div>

                  {/* Grouped Horizontal Bars */}
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="w-10 text-xs font-mono text-cyan-400">
                        {teamA.tag}
                      </span>
                      <div className="flex-1 h-4 bg-slate-800 rounded overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-cyan-600 to-cyan-400 transition-all duration-300"
                          style={{ width: `${wrA.toFixed(1)}%` }}
                        />
                      </div>
                      <span className="w-12 text-right text-xs font-mono tabular-nums text-slate-200">
                        {wrA.toFixed(0)}%
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="w-10 text-xs font-mono text-rose-400">
                        {teamB.tag}
                      </span>
                      <div className="flex-1 h-4 bg-slate-800 rounded overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-rose-600 to-rose-400 transition-all duration-300"
                          style={{ width: `${wrB.toFixed(1)}%` }}
                        />
                      </div>
                      <span className="w-12 text-right text-xs font-mono tabular-nums text-slate-200">
                        {wrB.toFixed(0)}%
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
