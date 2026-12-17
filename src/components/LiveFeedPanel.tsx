"use client";

import { useEffect, useState } from "react";
import type {
  LiveBookmakerLineDTO,
  LiveFeedResponseDTO,
  TeamDTO,
  UnifiedLiveMatchDTO,
} from "@/types/analytics";

interface LiveFeedPanelProps {
  teams: TeamDTO[];
  onLoadMatchIntoCalculator: (
    match: UnifiedLiveMatchDTO,
    targetTab: "pre-match" | "post-veto"
  ) => void;
  onSyncCompleted: () => Promise<void>;
  onToast: (type: "success" | "error", message: string) => void;
}

interface MatchOddsApiResponse {
  found: boolean;
  fixtureId?: string;
  cached: boolean;
  fetchedAt: string;
  apiCallsUsed: number;
  message?: string;
  error?: string;
  bestOddsA?: { price: number; bookmaker: string } | null;
  bestOddsB?: { price: number; bookmaker: string } | null;
  pinnacleLine?: LiveBookmakerLineDTO | null;
  bookmakers?: LiveBookmakerLineDTO[];
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function hasLocalTeam(teams: TeamDTO[], name: string, tag: string): boolean {
  const nName = normalize(name);
  const nTag = normalize(tag);
  return teams.some(
    (t) =>
      normalize(t.tag) === nTag ||
      normalize(t.name) === nName ||
      (nName.length >= 4 && normalize(t.name).includes(nName))
  );
}

function formatAge(iso?: string | null): string {
  if (!iso) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  return `${diffMin}m ago`;
}

export function LiveFeedPanel({
  teams,
  onLoadMatchIntoCalculator,
  onSyncCompleted,
  onToast,
}: LiveFeedPanelProps) {
  const [feed, setFeed] = useState<LiveFeedResponseDTO | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingOddsFixtures, setLoadingOddsFixtures] = useState<boolean>(false);
  const [fetchingMatchId, setFetchingMatchId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  async function fetchLiveFeed(options?: {
    forceRefresh?: boolean;
    includeOddsFixtures?: boolean;
  }) {
    const isOddsFixturesOnly = Boolean(options?.includeOddsFixtures);
    if (isOddsFixturesOnly) {
      setLoadingOddsFixtures(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const params = new URLSearchParams();
      if (options?.forceRefresh) params.set("refresh", "1");
      if (options?.includeOddsFixtures) params.set("includeOddsFixtures", "1");
      const query = params.toString();

      const res = await fetch(
        `/api/integrations/live-feed${query ? `?${query}` : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as LiveFeedResponseDTO;
      setFeed(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to fetch live feed"
      );
    } finally {
      setLoading(false);
      setLoadingOddsFixtures(false);
    }
  }

  useEffect(() => {
    void fetchLiveFeed();
  }, []);

  async function handleFetchSingleMatchOdds(
    match: UnifiedLiveMatchDTO,
    forceRefresh = false
  ) {
    setFetchingMatchId(match.id);
    try {
      const res = await fetch("/api/integrations/fetch-match-odds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fixtureId: match.oddsFixtureId,
          teamAName: match.teamAName,
          teamATag: match.teamATag,
          teamBName: match.teamBName,
          teamBTag: match.teamBTag,
          forceRefresh,
        }),
      });

      const data = (await res.json()) as MatchOddsApiResponse;
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to fetch match odds");
      }

      if (!data.found) {
        onToast(
          "error",
          `${data.message ?? "No OddsPapi odds found"} (${data.apiCallsUsed} req used)`
        );
        return;
      }

      setFeed((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          matches: prev.matches.map((item) =>
            item.id === match.id
              ? {
                  ...item,
                  oddsFixtureId: data.fixtureId ?? item.oddsFixtureId,
                  source:
                    item.source === "PANDASCORE"
                      ? "PANDASCORE+ODDSPAPI"
                      : item.source,
                  bestOddsA: data.bestOddsA ?? null,
                  bestOddsB: data.bestOddsB ?? null,
                  pinnacleLine: data.pinnacleLine ?? null,
                  bookmakers: data.bookmakers ?? [],
                  oddsCached: true,
                }
              : item
          ),
        };
      });

      onToast(
        "success",
        data.cached
          ? `Loaded ${match.teamATag} vs ${match.teamBTag} odds from cache (0 req)`
          : `Fetched live odds for ${match.teamATag} vs ${match.teamBTag} (${data.apiCallsUsed} req used, cached 10m)`
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof Error ? err.message : "Failed to fetch match odds"
      );
    } finally {
      setFetchingMatchId(null);
    }
  }

  async function handleSyncPandaScore() {
    setSyncing(true);
    try {
      const res = await fetch("/api/integrations/sync-pandascore", {
        method: "POST",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        syncedTeams?: number;
        syncedMatches?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Sync failed");
      }
      await onSyncCompleted();
      onToast(
        "success",
        `Synced ${data.syncedTeams ?? 0} new teams & ${data.syncedMatches ?? 0} matches from PandaScore`
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof Error ? err.message : "Failed to sync PandaScore"
      );
    } finally {
      setSyncing(false);
    }
  }

  const ps = feed?.providers.pandascore;
  const op = feed?.providers.oddspapi;
  const neitherConfigured =
    feed !== null && !ps?.configured && !op?.configured;

  return (
    <div className="space-y-4">
      {/* Provider Status & Quota-Saver Controls */}
      <div className="card bg-base-200/80 border border-slate-800 shadow-xl">
        <div className="card-body p-4 sm:p-5 gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
                  Live External Feeds (PandaScore + OddsPapi)
                </h2>
                <span className="badge badge-xs bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-mono">
                  QUOTA-SAVER ON (0 OddsPapi req on load)
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                PandaScore fixtures cache for 3m. OddsPapi only fires when you
                click <strong>Fetch Odds</strong> on a specific match (1 req,
                cached 10m).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void fetchLiveFeed({ forceRefresh: true })}
                className="btn btn-sm btn-primary"
              >
                {loading ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  "↻ Refresh PandaScore"
                )}
              </button>

              {op?.configured && (
                <button
                  type="button"
                  disabled={loadingOddsFixtures}
                  onClick={() =>
                    void fetchLiveFeed({
                      includeOddsFixtures: true,
                      forceRefresh: false,
                    })
                  }
                  className="btn btn-sm btn-outline border-amber-500/50 text-amber-300 hover:bg-amber-500/10"
                >
                  {loadingOddsFixtures ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : (
                    "Load OddsPapi List (1 req / 45m)"
                  )}
                </button>
              )}

              <button
                type="button"
                disabled={syncing || !ps?.configured}
                onClick={() => void handleSyncPandaScore()}
                className="btn btn-sm btn-outline border-cyan-500/50 text-cyan-300 hover:bg-cyan-500/10"
              >
                {syncing ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  "Sync PandaScore → DB"
                )}
              </button>
            </div>
          </div>

          {/* Provider Health Badges */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-base-300/80 border border-slate-800 rounded-lg p-3 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-200">
                  PandaScore API (1,000 req/hr)
                </div>
                <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                  {ps === undefined
                    ? "Checking..."
                    : !ps.configured
                      ? "Missing PANDASCORE_API_KEY in .env"
                      : ps.ok
                        ? `${ps.count} matches · ${ps.cached ? "Cached" : "Fresh"} ${formatAge(ps.fetchedAt)}`
                        : ps.error ?? "Connection error"}
                </div>
              </div>
              <span
                className={`badge badge-sm font-mono ${
                  !ps?.configured
                    ? "badge-warning badge-outline"
                    : ps.ok
                      ? "badge-success text-slate-950 font-bold"
                      : "badge-error"
                }`}
              >
                {!ps?.configured
                  ? "UNCONFIGURED"
                  : ps.ok
                    ? "CONNECTED"
                    : "ERROR"}
              </span>
            </div>

            <div className="bg-base-300/80 border border-slate-800 rounded-lg p-3 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-200">
                  OddsPapi v4 API (On-Demand Mode)
                </div>
                <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                  {op === undefined
                    ? "Checking..."
                    : !op.configured
                      ? "Missing ODDSPAPI_API_KEY in .env"
                      : op.ok
                        ? op.fetchedAt
                          ? `${op.count} fixtures cached (${formatAge(op.fetchedAt)})`
                          : "Standby — 0 req used until you click Fetch Odds"
                        : op.error ?? "Connection error"}
                </div>
              </div>
              <span
                className={`badge badge-sm font-mono ${
                  !op?.configured
                    ? "badge-warning badge-outline"
                    : op.ok
                      ? "badge-info text-slate-950 font-bold"
                      : "badge-error"
                }`}
              >
                {!op?.configured
                  ? "UNCONFIGURED"
                  : op.ok
                    ? "ON-DEMAND"
                    : "ERROR"}
              </span>
            </div>
          </div>

          {neitherConfigured && (
            <div className="alert bg-slate-900/90 border border-amber-500/40 text-xs text-slate-300">
              <div className="space-y-1">
                <div className="font-semibold text-amber-300">
                  Add your API keys to <code>.env</code> and restart{" "}
                  <code>npm run dev</code>:
                </div>
                <pre className="font-mono text-[11px] text-cyan-300 bg-slate-950 px-3 py-2 rounded border border-slate-800 overflow-x-auto">
{`PANDASCORE_API_KEY="your_pandascore_bearer_token"
ODDSPAPI_API_KEY="your_oddspapi_v4_key"
ODDSPAPI_VALORANT_SPORT_ID="61"`}
                </pre>
              </div>
            </div>
          )}

          {error && (
            <div className="alert alert-error text-xs">
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>

      {/* Live Match Cards */}
      {feed && feed.matches.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {feed.matches.map((m) => {
            const matchedA = hasLocalTeam(teams, m.teamAName, m.teamATag);
            const matchedB = hasLocalTeam(teams, m.teamBName, m.teamBTag);
            const isFetchingThis = fetchingMatchId === m.id;
            const hasOdds = Boolean(m.bestOddsA || m.bestOddsB);

            return (
              <div
                key={m.id}
                className="card bg-base-200/90 border border-slate-800 hover:border-slate-700 shadow-xl transition-colors"
              >
                <div className="card-body p-4 sm:p-5 gap-3">
                  {/* Top Meta Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {m.status === "LIVE" ? (
                        <span className="badge badge-xs badge-error font-mono font-bold animate-pulse">
                          ● LIVE
                        </span>
                      ) : (
                        <span className="badge badge-xs badge-ghost font-mono">
                          UPCOMING
                        </span>
                      )}
                      <span className="badge badge-xs badge-primary font-mono">
                        {m.format}
                      </span>
                      <span className="text-xs text-slate-400 truncate max-w-[200px]">
                        {m.tournament}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {m.oddsCached && (
                        <span className="badge badge-xs bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-mono">
                          ODDS CACHED
                        </span>
                      )}
                      <span className="badge badge-xs badge-outline border-slate-700 text-slate-400 font-mono">
                        {m.source}
                      </span>
                    </div>
                  </div>

                  {/* Teams & Best Odds */}
                  <div className="grid grid-cols-11 items-center gap-2 bg-base-300/70 rounded-lg p-3 border border-slate-800">
                    <div className="col-span-5">
                      <div className="font-mono font-bold text-cyan-400 text-sm">
                        {m.teamATag}
                        {!matchedA && (
                          <span
                            title="Team not yet in local DB — click Sync PandaScore → DB"
                            className="text-[10px] text-amber-400 ml-1"
                          >
                            (new)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-200 truncate">
                        {m.teamAName}
                      </div>
                      {m.bestOddsA ? (
                        <div className="text-xs font-mono text-emerald-400 mt-1">
                          Best: {m.bestOddsA.price.toFixed(2)}{" "}
                          <span className="text-[10px] text-slate-400">
                            ({m.bestOddsA.bookmaker})
                          </span>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500 mt-1">
                          Click Fetch Odds →
                        </div>
                      )}
                    </div>

                    <div className="col-span-1 text-center text-xs font-mono text-slate-500">
                      VS
                    </div>

                    <div className="col-span-5 text-right">
                      <div className="font-mono font-bold text-rose-400 text-sm">
                        {!matchedB && (
                          <span
                            title="Team not yet in local DB — click Sync PandaScore → DB"
                            className="text-[10px] text-amber-400 mr-1"
                          >
                            (new)
                          </span>
                        )}
                        {m.teamBTag}
                      </div>
                      <div className="text-xs text-slate-200 truncate">
                        {m.teamBName}
                      </div>
                      {m.bestOddsB ? (
                        <div className="text-xs font-mono text-emerald-400 mt-1">
                          <span className="text-[10px] text-slate-400">
                            ({m.bestOddsB.bookmaker})
                          </span>{" "}
                          Best: {m.bestOddsB.price.toFixed(2)}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500 mt-1">
                          On-demand (1 req)
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Pinnacle Sharp Line & Bookmaker Chips */}
                  {m.bookmakers.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                      {m.pinnacleLine && (
                        <span className="badge badge-xs bg-cyan-500/15 border-cyan-500/40 text-cyan-300">
                          Pinnacle: {m.pinnacleLine.oddsTeamA.toFixed(2)} /{" "}
                          {m.pinnacleLine.oddsTeamB.toFixed(2)}
                        </span>
                      )}
                      {m.bookmakers
                        .filter(
                          (b) => !b.bookmaker.toLowerCase().includes("pinnacle")
                        )
                        .slice(0, 3)
                        .map((b) => (
                          <span
                            key={b.bookmaker}
                            className="badge badge-xs badge-ghost text-slate-400"
                          >
                            {b.bookmaker}: {b.oddsTeamA.toFixed(2)} /{" "}
                            {b.oddsTeamB.toFixed(2)}
                          </span>
                        ))}
                    </div>
                  )}

                  {/* Picked Maps from PandaScore */}
                  {m.pickedMaps.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-slate-400 text-[11px]">
                        Picked Maps:
                      </span>
                      {m.pickedMaps.map((mapName, idx) => (
                        <span
                          key={`${mapName}-${idx}`}
                          className="badge badge-xs badge-primary badge-outline font-mono"
                        >
                          M{idx + 1} {mapName}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                    <span className="text-[11px] text-slate-500 font-mono">
                      {new Date(m.scheduledAt).toLocaleString()}
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {op?.configured && (
                        <button
                          type="button"
                          disabled={isFetchingThis}
                          onClick={() =>
                            void handleFetchSingleMatchOdds(m, hasOdds)
                          }
                          className="btn btn-xs btn-outline border-amber-500/50 text-amber-300 hover:bg-amber-500/10"
                        >
                          {isFetchingThis ? (
                            <span className="loading loading-spinner loading-xs" />
                          ) : hasOdds ? (
                            "↻ Refresh Odds (1 req)"
                          ) : (
                            "⚡ Fetch Odds (1 req)"
                          )}
                        </button>
                      )}

                      {m.pickedMaps.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onLoadMatchIntoCalculator(m, "post-veto")
                          }
                          className="btn btn-xs btn-outline border-cyan-500/50 text-cyan-300"
                        >
                          Post-Veto
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          onLoadMatchIntoCalculator(m, "pre-match")
                        }
                        className="btn btn-xs btn-success text-slate-950 font-semibold"
                      >
                        Load +EV Calc
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {feed &&
        feed.matches.length === 0 &&
        !neitherConfigured &&
        !loading && (
          <div className="card bg-base-200/70 border border-slate-800">
            <div className="card-body py-10 text-center text-sm text-slate-400">
              No live or upcoming Valorant matches returned right now. Click{" "}
              <strong>Refresh PandaScore</strong> or{" "}
              <strong>Load OddsPapi List</strong> to check again.
            </div>
          </div>
        )}
    </div>
  );
}
