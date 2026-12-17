"use client";

import type { SeriesFormat } from "@/lib/math-engine";
import type { MatchDTO, TeamDTO } from "@/types/analytics";

interface MatchupControlsProps {
  teams: TeamDTO[];
  matches: MatchDTO[];
  teamAId: string;
  teamBId: string;
  format: SeriesFormat;
  oddsA: string;
  oddsB: string;
  bankroll: string;
  onTeamAChange: (id: string) => void;
  onTeamBChange: (id: string) => void;
  onSwapTeams: () => void;
  onFormatChange: (format: SeriesFormat) => void;
  onOddsAChange: (val: string) => void;
  onOddsBChange: (val: string) => void;
  onBankrollChange: (val: string) => void;
  onSelectMatchPreset: (match: MatchDTO) => void;
}

const FORMATS: SeriesFormat[] = ["BO1", "BO3", "BO5"];

export function MatchupControls({
  teams,
  matches,
  teamAId,
  teamBId,
  format,
  oddsA,
  oddsB,
  bankroll,
  onTeamAChange,
  onTeamBChange,
  onSwapTeams,
  onFormatChange,
  onOddsAChange,
  onOddsBChange,
  onBankrollChange,
  onSelectMatchPreset,
}: MatchupControlsProps) {
  const upcomingMatches = matches.filter((m) => m.status !== "CANCELLED");

  return (
    <section className="card bg-base-200/80 border border-slate-800 shadow-xl">
      <div className="card-body p-4 sm:p-5 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Matchup &amp; Market Parameters
            </h2>
          </div>

          {upcomingMatches.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400 hidden sm:inline">
                Quick Load:
              </span>
              <select
                className="select select-xs select-bordered bg-base-300 border-slate-700 text-xs max-w-[230px]"
                defaultValue=""
                onChange={(e) => {
                  const found = upcomingMatches.find(
                    (m) => m.id === e.target.value
                  );
                  if (found) onSelectMatchPreset(found);
                }}
              >
                <option value="" disabled>
                  Select VCT Match Preset...
                </option>
                {upcomingMatches.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.teamA.tag} vs {m.teamB.tag} ({m.format}) — {m.tournament}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          {/* Team A */}
          <div className="md:col-span-3 form-control">
            <label className="label py-1">
              <span className="label-text text-xs font-medium text-cyan-400">
                TEAM A
              </span>
            </label>
            <select
              className="select select-sm select-bordered w-full bg-base-300 border-slate-700 focus:border-cyan-400"
              value={teamAId}
              onChange={(e) => onTeamAChange(e.target.value)}
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id} disabled={t.id === teamBId}>
                  [{t.tag}] {t.name} ({t.region} · {Math.round(t.eloRating)})
                </option>
              ))}
            </select>
          </div>

          {/* Swap */}
          <div className="md:col-span-1 flex justify-center">
            <button
              type="button"
              onClick={onSwapTeams}
              title="Swap Team A and Team B"
              className="btn btn-sm btn-ghost border border-slate-700 hover:border-slate-500 w-full md:w-auto"
            >
              ⇄
            </button>
          </div>

          {/* Team B */}
          <div className="md:col-span-3 form-control">
            <label className="label py-1">
              <span className="label-text text-xs font-medium text-rose-400">
                TEAM B
              </span>
            </label>
            <select
              className="select select-sm select-bordered w-full bg-base-300 border-slate-700 focus:border-rose-400"
              value={teamBId}
              onChange={(e) => onTeamBChange(e.target.value)}
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id} disabled={t.id === teamAId}>
                  [{t.tag}] {t.name} ({t.region} · {Math.round(t.eloRating)})
                </option>
              ))}
            </select>
          </div>

          {/* Format */}
          <div className="md:col-span-2 form-control">
            <label className="label py-1">
              <span className="label-text text-xs font-medium text-slate-400">
                FORMAT
              </span>
            </label>
            <div className="join w-full">
              {FORMATS.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => onFormatChange(f)}
                  className={`btn btn-sm join-item flex-1 ${
                    format === f
                      ? "btn-primary text-white"
                      : "bg-base-300 border-slate-700 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* Bankroll */}
          <div className="md:col-span-3 form-control">
            <label className="label py-1">
              <span className="label-text text-xs font-medium text-slate-400">
                SIMULATED BANKROLL ($)
              </span>
            </label>
            <input
              type="number"
              min="10"
              step="50"
              value={bankroll}
              onChange={(e) => onBankrollChange(e.target.value)}
              className="input input-sm input-bordered w-full bg-base-300 border-slate-700 tabular-nums font-mono"
              placeholder="1000"
            />
          </div>
        </div>

        {/* Decimal Odds Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-800/80">
          <div className="form-control">
            <label className="label py-1">
              <span className="label-text text-xs text-slate-400">
                Team A Bookmaker Decimal Odds
              </span>
              <span className="label-text-alt text-xs text-cyan-400 font-mono">
                e.g. 1.85
              </span>
            </label>
            <input
              type="number"
              min="1.01"
              step="0.01"
              value={oddsA}
              onChange={(e) => onOddsAChange(e.target.value)}
              className="input input-sm input-bordered bg-base-300 border-slate-700 focus:border-cyan-400 tabular-nums font-mono"
            />
          </div>

          <div className="form-control">
            <label className="label py-1">
              <span className="label-text text-xs text-slate-400">
                Team B Bookmaker Decimal Odds
              </span>
              <span className="label-text-alt text-xs text-rose-400 font-mono">
                e.g. 2.05
              </span>
            </label>
            <input
              type="number"
              min="1.01"
              step="0.01"
              value={oddsB}
              onChange={(e) => onOddsBChange(e.target.value)}
              className="input input-sm input-bordered bg-base-300 border-slate-700 focus:border-rose-400 tabular-nums font-mono"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
