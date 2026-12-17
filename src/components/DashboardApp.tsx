"use client";

import { useState } from "react";
import type { PaperTradingSummary, SeriesFormat } from "@/lib/math-engine";
import type {
  BetSimulationDTO,
  MatchDTO,
  SimulationsResponseDTO,
  TeamDTO,
  UnifiedLiveMatchDTO,
} from "@/types/analytics";
import { LiveFeedPanel } from "@/components/LiveFeedPanel";
import { MatchupControls } from "@/components/MatchupControls";
import { PaperTradingTracker } from "@/components/PaperTradingTracker";
import { PostVetoMode } from "@/components/PostVetoMode";
import { PreMatchCalculator } from "@/components/PreMatchCalculator";
import { SimplePicksView } from "@/components/SimplePicksView";
import { TodayPicksSimple } from "@/components/TodayPicksSimple";

type ViewMode = "simple" | "pro";

type ActiveTab =
  | "simple-picks"
  | "pre-match"
  | "post-veto"
  | "paper-trading"
  | "live-feed";

interface DashboardAppProps {
  initialTeams: TeamDTO[];
  initialMatches: MatchDTO[];
  initialSimulations: BetSimulationDTO[];
  initialSummary: PaperTradingSummary;
}

function normalizeTeamKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function DashboardApp({
  initialTeams,
  initialMatches,
  initialSimulations,
  initialSummary,
}: DashboardAppProps) {
  const [viewMode, setViewMode] = useState<ViewMode>("simple");
  const [activeTab, setActiveTab] = useState<ActiveTab>("simple-picks");

  const [teams, setTeams] = useState<TeamDTO[]>(initialTeams);
  const [matches, setMatches] = useState<MatchDTO[]>(initialMatches);

  const [teamAId, setTeamAId] = useState<string>(initialTeams[0]?.id ?? "");
  const [teamBId, setTeamBId] = useState<string>(initialTeams[1]?.id ?? "");
  const [format, setFormat] = useState<SeriesFormat>("BO3");
  const [oddsA, setOddsA] = useState<string>("1.92");
  const [oddsB, setOddsB] = useState<string>("1.92");
  const [bankroll, setBankroll] = useState<string>("1000");
  const [selectedMaps, setSelectedMaps] = useState<string[]>([
    "Ascent",
    "Lotus",
    "Sunset",
  ]);
  const [selectedMatchId, setSelectedMatchId] = useState<string | undefined>(
    undefined
  );

  const [simulations, setSimulations] =
    useState<BetSimulationDTO[]>(initialSimulations);
  const [summary, setSummary] = useState<PaperTradingSummary>(initialSummary);
  const [loggingTeamId, setLoggingTeamId] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const teamA = teams.find((t) => t.id === teamAId) ?? teams[0];
  const teamB = teams.find((t) => t.id === teamBId) ?? teams[1];

  const parsedOddsA = Number(oddsA) || 0;
  const parsedOddsB = Number(oddsB) || 0;
  const parsedBankroll = Number(bankroll) || 0;

  function showToast(type: "success" | "error", message: string) {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  }

  async function refreshTeamsAndMatches() {
    const [teamsRes, matchesRes] = await Promise.all([
      fetch("/api/teams", { cache: "no-store" }),
      fetch("/api/matches", { cache: "no-store" }),
    ]);
    if (teamsRes.ok) {
      const nextTeams = (await teamsRes.json()) as TeamDTO[];
      setTeams(nextTeams);
    }
    if (matchesRes.ok) {
      const nextMatches = (await matchesRes.json()) as MatchDTO[];
      setMatches(nextMatches);
    }
  }

  async function refreshSimulations() {
    const res = await fetch("/api/simulations", { cache: "no-store" });
    if (!res.ok) throw new Error("Failed to refresh simulations");
    const data = (await res.json()) as SimulationsResponseDTO;
    setSimulations(data.simulations);
    setSummary(data.summary);
  }

  async function handleLogPaperBet(params: {
    selectedTeamId: string;
    modelProb: number;
    bookmakerOdds: number;
    modeLabel: string;
  }) {
    if (!teamA || !teamB) return;
    setLoggingTeamId(params.selectedTeamId);
    try {
      const res = await fetch("/api/simulations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchId: selectedMatchId,
          teamAId: teamA.id,
          teamBId: teamB.id,
          format,
          tournament: params.modeLabel,
          selectedTeamId: params.selectedTeamId,
          modelProb: params.modelProb,
          bookmakerOdds: params.bookmakerOdds,
          bankrollAtTime: parsedBankroll > 0 ? parsedBankroll : 1000,
        }),
      });

      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? "Failed to log paper bet");
      }

      await refreshSimulations();
      const pickedTeam =
        params.selectedTeamId === teamA.id ? teamA.tag : teamB.tag;
      showToast(
        "success",
        `Logged paper bet on ${pickedTeam} @ ${params.bookmakerOdds.toFixed(2)}`
      );
    } catch (error) {
      showToast(
        "error",
        error instanceof Error ? error.message : "Failed to log paper bet"
      );
    } finally {
      setLoggingTeamId(null);
    }
  }

  async function handleUpdateSimulation(
    id: string,
    payload: { closingOdds?: number | null; result?: "PENDING" | "WIN" | "LOSS" }
  ) {
    const res = await fetch(`/api/simulations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      showToast("error", "Failed to update paper bet");
      return;
    }
    await refreshSimulations();
    showToast("success", "Updated paper bet record");
  }

  async function handleDeleteSimulation(id: string) {
    const res = await fetch(`/api/simulations/${id}`, { method: "DELETE" });
    if (!res.ok) {
      showToast("error", "Failed to delete paper bet");
      return;
    }
    await refreshSimulations();
    showToast("success", "Removed paper bet from ledger");
  }

  function handleSwapTeams() {
    setTeamAId(teamBId);
    setTeamBId(teamAId);
    setOddsA(oddsB);
    setOddsB(oddsA);
    setSelectedMatchId(undefined);
  }

  function handleSelectMatchPreset(match: MatchDTO) {
    setTeamAId(match.teamAId);
    setTeamBId(match.teamBId);
    setFormat(match.format);
    setSelectedMatchId(match.id);
  }

  function findLocalTeam(name: string, tag: string): TeamDTO | undefined {
    const nName = normalizeTeamKey(name);
    const nTag = normalizeTeamKey(tag);
    return teams.find(
      (t) =>
        normalizeTeamKey(t.tag) === nTag ||
        normalizeTeamKey(t.name) === nName ||
        (nName.length >= 4 && normalizeTeamKey(t.name).includes(nName))
    );
  }

  function handleLoadLiveMatch(
    liveMatch: UnifiedLiveMatchDTO,
    targetTab: "pre-match" | "post-veto"
  ) {
    const foundA = findLocalTeam(liveMatch.teamAName, liveMatch.teamATag);
    const foundB = findLocalTeam(liveMatch.teamBName, liveMatch.teamBTag);

    if (foundA) setTeamAId(foundA.id);
    if (foundB && foundB.id !== foundA?.id) setTeamBId(foundB.id);

    setFormat(liveMatch.format);
    if (liveMatch.bestOddsA) setOddsA(liveMatch.bestOddsA.price.toFixed(2));
    if (liveMatch.bestOddsB) setOddsB(liveMatch.bestOddsB.price.toFixed(2));
    if (liveMatch.pickedMaps.length > 0) {
      setSelectedMaps(liveMatch.pickedMaps);
    }
    setSelectedMatchId(undefined);
    setActiveTab(targetTab === "pre-match" ? "simple-picks" : targetTab);

    if (!foundA || !foundB) {
      showToast(
        "error",
        "Loaded odds/format. Click 'Sync PandaScore → DB' to add missing teams into your database."
      );
    } else {
      showToast(
        "success",
        `Loaded ${foundA.tag} vs ${foundB.tag} (${liveMatch.format}) with live odds`
      );
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0b101d]/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-rose-500 to-cyan-500 flex items-center justify-center font-mono font-black text-slate-950 text-sm shadow-lg">
              +EV
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-100 leading-tight">
                VCT +EV Analytics
              </h1>
              <p className="text-[11px] text-slate-400">
                Valorant Probability Engine &amp; Paper Trading
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="join border border-slate-700 rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => setViewMode("simple")}
                className={`btn btn-xs join-item border-0 ${
                  viewMode === "simple"
                    ? "btn-success text-slate-950 font-bold"
                    : "bg-base-200 text-slate-300"
                }`}
              >
                โหมดดูง่าย
              </button>
              <button
                type="button"
                onClick={() => setViewMode("pro")}
                className={`btn btn-xs join-item border-0 ${
                  viewMode === "pro"
                    ? "btn-primary text-white font-bold"
                    : "bg-base-200 text-slate-300"
                }`}
              >
                โหมด Pro
              </button>
            </div>
            <span className="hidden sm:inline-flex badge badge-outline border-amber-500/40 text-amber-300 text-[11px] font-mono">
              PAPER ONLY
            </span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {viewMode === "simple" ? (
          <TodayPicksSimple />
        ) : (
          <>
        {/* Tab Navigation */}
        <div
          role="tablist"
          className="tabs tabs-boxed bg-base-200/90 border border-slate-800 p-1.5 gap-1 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
        >
          <button
            role="tab"
            type="button"
            onClick={() => setActiveTab("simple-picks")}
            className={`tab font-semibold text-xs sm:text-sm ${
              activeTab === "simple-picks"
                ? "tab-active !bg-emerald-500 !text-slate-950 font-bold"
                : "text-emerald-300 hover:text-white"
            }`}
          >
            🎯 ฟันธง (ดูง่าย)
          </button>
          <button
            role="tab"
            type="button"
            onClick={() => setActiveTab("pre-match")}
            className={`tab font-semibold text-xs sm:text-sm ${
              activeTab === "pre-match"
                ? "tab-active !bg-primary !text-white"
                : "text-slate-300 hover:text-white"
            }`}
          >
            📊 Pro EV Calc
          </button>
          <button
            role="tab"
            type="button"
            onClick={() => setActiveTab("post-veto")}
            className={`tab font-semibold text-xs sm:text-sm ${
              activeTab === "post-veto"
                ? "tab-active !bg-primary !text-white"
                : "text-slate-300 hover:text-white"
            }`}
          >
            🗺️ Post-Veto
          </button>
          <button
            role="tab"
            type="button"
            onClick={() => setActiveTab("paper-trading")}
            className={`tab font-semibold text-xs sm:text-sm ${
              activeTab === "paper-trading"
                ? "tab-active !bg-primary !text-white"
                : "text-slate-300 hover:text-white"
            }`}
          >
            📒 Paper ({simulations.length})
          </button>
          <button
            role="tab"
            type="button"
            onClick={() => setActiveTab("live-feed")}
            className={`tab font-semibold text-xs sm:text-sm ${
              activeTab === "live-feed"
                ? "tab-active !bg-primary !text-white"
                : "text-cyan-300 hover:text-white"
            }`}
          >
            ⚡ Live API
          </button>
        </div>

        {/* Simple Picks Default Tab */}
        {activeTab === "simple-picks" && teamA && teamB && (
          <SimplePicksView
            teams={teams}
            matches={matches}
            teamA={teamA}
            teamB={teamB}
            format={format}
            oddsA={oddsA}
            oddsB={oddsB}
            bankroll={bankroll}
            loggingTeamId={loggingTeamId}
            onTeamAChange={(id) => {
              setTeamAId(id);
              setSelectedMatchId(undefined);
            }}
            onTeamBChange={(id) => {
              setTeamBId(id);
              setSelectedMatchId(undefined);
            }}
            onFormatChange={setFormat}
            onOddsAChange={setOddsA}
            onOddsBChange={setOddsB}
            onSelectMatchPreset={handleSelectMatchPreset}
            onLogPaperBet={handleLogPaperBet}
            onOpenPostVeto={() => setActiveTab("post-veto")}
            onOpenLiveFeed={() => setActiveTab("live-feed")}
          />
        )}

        {/* Shared Matchup Controls for Tabs 1 & 2 */}
        {(activeTab === "pre-match" || activeTab === "post-veto") && (
          <MatchupControls
            teams={teams}
            matches={matches}
            teamAId={teamAId}
            teamBId={teamBId}
            format={format}
            oddsA={oddsA}
            oddsB={oddsB}
            bankroll={bankroll}
            onTeamAChange={(id) => {
              setTeamAId(id);
              setSelectedMatchId(undefined);
            }}
            onTeamBChange={(id) => {
              setTeamBId(id);
              setSelectedMatchId(undefined);
            }}
            onSwapTeams={handleSwapTeams}
            onFormatChange={setFormat}
            onOddsAChange={setOddsA}
            onOddsBChange={setOddsB}
            onBankrollChange={setBankroll}
            onSelectMatchPreset={handleSelectMatchPreset}
          />
        )}

        {/* Active Tab View */}
        {activeTab === "pre-match" && teamA && teamB && (
          <PreMatchCalculator
            teamA={teamA}
            teamB={teamB}
            format={format}
            oddsA={parsedOddsA}
            oddsB={parsedOddsB}
            bankroll={parsedBankroll}
            loggingTeamId={loggingTeamId}
            onLogPaperBet={handleLogPaperBet}
          />
        )}

        {activeTab === "post-veto" && teamA && teamB && (
          <PostVetoMode
            teamA={teamA}
            teamB={teamB}
            format={format}
            oddsA={parsedOddsA}
            oddsB={parsedOddsB}
            bankroll={parsedBankroll}
            selectedMaps={selectedMaps}
            onSelectedMapsChange={setSelectedMaps}
            loggingTeamId={loggingTeamId}
            onLogPaperBet={handleLogPaperBet}
          />
        )}

        {activeTab === "paper-trading" && (
          <PaperTradingTracker
            simulations={simulations}
            summary={summary}
            onUpdateSimulation={handleUpdateSimulation}
            onDeleteSimulation={handleDeleteSimulation}
          />
        )}

        {activeTab === "live-feed" && (
          <LiveFeedPanel
            teams={teams}
            onLoadMatchIntoCalculator={handleLoadLiveMatch}
            onSyncCompleted={refreshTeamsAndMatches}
            onToast={showToast}
          />
        )}
          </>
        )}
      </main>

      {/* Footer Disclaimer */}
      <footer className="border-t border-slate-800/80 py-4 text-center text-xs text-slate-500">
        Analytics &amp; Paper Trading Simulation Only · No Real-Money Wagering ·
        PandaScore &amp; OddsPapi Live Integration
      </footer>

      {/* Toast Notification */}
      {toast && (
        <div className="toast toast-end toast-bottom z-50">
          <div
            className={`alert text-sm shadow-xl ${
              toast.type === "success"
                ? "alert-success text-slate-950 font-semibold"
                : "alert-error text-white"
            }`}
          >
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
