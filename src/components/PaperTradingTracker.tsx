"use client";

import { useState } from "react";
import {
  calculateClvPercent,
  type PaperTradingSummary,
} from "@/lib/math-engine";
import type { BetSimulationDTO } from "@/types/analytics";

interface PaperTradingTrackerProps {
  simulations: BetSimulationDTO[];
  summary: PaperTradingSummary;
  onUpdateSimulation: (
    id: string,
    payload: { closingOdds?: number | null; result?: "PENDING" | "WIN" | "LOSS" }
  ) => Promise<void>;
  onDeleteSimulation: (id: string) => Promise<void>;
}

export function PaperTradingTracker({
  simulations,
  summary,
  onUpdateSimulation,
  onDeleteSimulation,
}: PaperTradingTrackerProps) {
  const [closingDrafts, setClosingDrafts] = useState<Record<string, string>>(
    {}
  );
  const [savingId, setSavingId] = useState<string | null>(null);

  async function handleSaveClosingOdds(sim: BetSimulationDTO) {
    const raw = closingDrafts[sim.id];
    if (raw === undefined) return;
    const trimmed = raw.trim();
    const parsed = trimmed === "" ? null : Number(trimmed);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed <= 1)) {
      return;
    }

    setSavingId(sim.id);
    try {
      await onUpdateSimulation(sim.id, { closingOdds: parsed });
      setClosingDrafts((prev) => {
        const next = { ...prev };
        delete next[sim.id];
        return next;
      });
    } finally {
      setSavingId(null);
    }
  }

  async function handleResultChange(
    sim: BetSimulationDTO,
    result: "PENDING" | "WIN" | "LOSS"
  ) {
    setSavingId(sim.id);
    try {
      await onUpdateSimulation(sim.id, { result });
    } finally {
      setSavingId(null);
    }
  }

  async function handleDelete(id: string) {
    setSavingId(id);
    try {
      await onDeleteSimulation(id);
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card bg-base-200/90 border border-slate-800 shadow-lg">
          <div className="card-body p-4 gap-1">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">
              Total Simulated ROI
            </span>
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                summary.totalSimulatedRoi >= 0
                  ? "text-emerald-400"
                  : "text-rose-400"
              }`}
            >
              {summary.totalSimulatedRoi >= 0 ? "+" : ""}
              {summary.totalSimulatedRoi.toFixed(2)}%
            </span>
            <span className="text-xs text-slate-500">
              Staked: ${summary.totalStaked.toFixed(2)} ({summary.settledBets}{" "}
              settled)
            </span>
          </div>
        </div>

        <div className="card bg-base-200/90 border border-slate-800 shadow-lg">
          <div className="card-body p-4 gap-1">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">
              Win Rate
            </span>
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-100">
              {summary.winRate.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-500">
              {summary.wins}W – {summary.losses}L · {summary.pendingBets}{" "}
              pending
            </span>
          </div>
        </div>

        <div className="card bg-base-200/90 border border-slate-800 shadow-lg">
          <div className="card-body p-4 gap-1">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">
              Average CLV%
            </span>
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                summary.averageClv === null
                  ? "text-slate-400"
                  : summary.averageClv >= 0
                    ? "text-cyan-400"
                    : "text-rose-400"
              }`}
            >
              {summary.averageClv === null
                ? "—"
                : `${summary.averageClv >= 0 ? "+" : ""}${summary.averageClv.toFixed(2)}%`}
            </span>
            <span className="text-xs text-slate-500">
              {summary.clvCount} picks with closing line
            </span>
          </div>
        </div>

        <div className="card bg-base-200/90 border border-slate-800 shadow-lg">
          <div className="card-body p-4 gap-1">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">
              Net Simulated P&amp;L
            </span>
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                summary.netProfit >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {summary.netProfit >= 0 ? "+" : "-"}$
              {Math.abs(summary.netProfit).toFixed(2)}
            </span>
            <span className="text-xs text-slate-500">
              Paper trading ledger only
            </span>
          </div>
        </div>
      </div>

      {/* Logged Picks Table */}
      <div className="card bg-base-200/80 border border-slate-800 shadow-xl">
        <div className="card-body p-4 sm:p-5 gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              Paper Trading Ledger ({simulations.length})
            </h3>
            <span className="text-xs text-slate-400">
              Update closing odds to measure Closing Line Value (CLV%)
            </span>
          </div>

          {simulations.length === 0 ? (
            <div className="text-center py-10 text-slate-400 text-sm">
              No paper bets logged yet. Evaluate a matchup in Pre-Match or
              Post-Veto Live Mode and click{" "}
              <strong className="text-slate-200">Log Paper Bet</strong>.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table table-sm w-full">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                    <th>Matchup</th>
                    <th>Pick</th>
                    <th className="text-right">Model %</th>
                    <th className="text-right">Book Odds</th>
                    <th>Closing Odds</th>
                    <th className="text-right">CLV%</th>
                    <th className="text-right">EV%</th>
                    <th className="text-right">Stake</th>
                    <th>Result</th>
                    <th className="text-right">P&amp;L</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {simulations.map((sim) => {
                    const draftVal =
                      closingDrafts[sim.id] ??
                      (sim.closingOdds !== null
                        ? sim.closingOdds.toFixed(2)
                        : "");
                    const isDirty = closingDrafts[sim.id] !== undefined;

                    const clv =
                      sim.closingOdds && sim.closingOdds > 1
                        ? calculateClvPercent(
                            sim.bookmakerOdds,
                            sim.closingOdds
                          )
                        : null;

                    const pnl =
                      sim.result === "WIN"
                        ? sim.suggestedStake * (sim.bookmakerOdds - 1)
                        : sim.result === "LOSS"
                          ? -sim.suggestedStake
                          : 0;

                    return (
                      <tr key={sim.id} className="hover:bg-slate-900/50">
                        <td>
                          <div className="font-mono text-xs font-semibold text-slate-200">
                            {sim.match.teamA.tag} vs {sim.match.teamB.tag}
                            <span className="badge badge-xs badge-ghost ml-1.5">
                              {sim.match.format}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                            {sim.match.tournament}
                          </div>
                        </td>

                        <td>
                          <span className="badge badge-sm bg-cyan-500/15 border-cyan-500/40 text-cyan-300 font-mono font-semibold">
                            {sim.selectedTeam.tag}
                          </span>
                        </td>

                        <td className="text-right font-mono tabular-nums text-xs">
                          {(sim.modelProb * 100).toFixed(1)}%
                        </td>

                        <td className="text-right font-mono tabular-nums text-xs font-semibold">
                          {sim.bookmakerOdds.toFixed(2)}
                        </td>

                        <td>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="1.01"
                              step="0.01"
                              placeholder="—"
                              value={draftVal}
                              onChange={(e) =>
                                setClosingDrafts((prev) => ({
                                  ...prev,
                                  [sim.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  void handleSaveClosingOdds(sim);
                                }
                              }}
                              className="input input-xs input-bordered w-20 bg-base-300 border-slate-700 font-mono tabular-nums"
                            />
                            {isDirty && (
                              <button
                                type="button"
                                disabled={savingId === sim.id}
                                onClick={() => void handleSaveClosingOdds(sim)}
                                className="btn btn-xs btn-primary"
                              >
                                Save
                              </button>
                            )}
                          </div>
                        </td>

                        <td className="text-right font-mono tabular-nums text-xs">
                          {clv === null ? (
                            <span className="text-slate-500">—</span>
                          ) : (
                            <span
                              className={
                                clv >= 0
                                  ? "text-emerald-400 font-semibold"
                                  : "text-rose-400 font-semibold"
                              }
                            >
                              {clv >= 0 ? "+" : ""}
                              {clv.toFixed(2)}%
                            </span>
                          )}
                        </td>

                        <td className="text-right font-mono tabular-nums text-xs">
                          <span
                            className={
                              sim.evPercent >= 0
                                ? "text-emerald-400"
                                : "text-rose-400"
                            }
                          >
                            {sim.evPercent >= 0 ? "+" : ""}
                            {sim.evPercent.toFixed(2)}%
                          </span>
                        </td>

                        <td className="text-right font-mono tabular-nums text-xs">
                          ${sim.suggestedStake.toFixed(2)}
                        </td>

                        <td>
                          <select
                            disabled={savingId === sim.id}
                            value={sim.result}
                            onChange={(e) =>
                              void handleResultChange(
                                sim,
                                e.target.value as "PENDING" | "WIN" | "LOSS"
                              )
                            }
                            className={`select select-xs select-bordered font-mono ${
                              sim.result === "WIN"
                                ? "border-emerald-500/60 text-emerald-400 bg-emerald-950/30"
                                : sim.result === "LOSS"
                                  ? "border-rose-500/60 text-rose-400 bg-rose-950/30"
                                  : "border-amber-500/40 text-amber-300 bg-base-300"
                            }`}
                          >
                            <option value="PENDING">PENDING</option>
                            <option value="WIN">WIN</option>
                            <option value="LOSS">LOSS</option>
                          </select>
                        </td>

                        <td className="text-right font-mono tabular-nums text-xs font-semibold">
                          {sim.result === "PENDING" ? (
                            <span className="text-slate-500">—</span>
                          ) : (
                            <span
                              className={
                                pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                              }
                            >
                              {pnl >= 0 ? "+" : "-"}${Math.abs(pnl).toFixed(2)}
                            </span>
                          )}
                        </td>

                        <td className="text-right">
                          <button
                            type="button"
                            disabled={savingId === sim.id}
                            onClick={() => void handleDelete(sim.id)}
                            title="Delete paper bet"
                            className="btn btn-xs btn-ghost text-slate-500 hover:text-rose-400"
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
