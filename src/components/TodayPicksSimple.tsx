"use client";

import { useEffect, useState } from "react";
import type {
  TodayPickDTO,
  TrackRecordDTO,
} from "@/app/api/picks/today/route";
import type { BacktestSummary } from "@/lib/elo-engine";
import {
  calculateEvPercent,
  calculateNoVigProbabilities,
} from "@/lib/math-engine";

interface TodayPicksResponse {
  source: "PANDASCORE" | "DATABASE";
  fetchedAt: string;
  historicalSampleSize: number;
  storedHistoryCount: number;
  vlrPlayersTracked?: number;
  backtest: BacktestSummary;
  trackRecord?: TrackRecordDTO;
  oddsPapiEnabled: boolean;
  picks: TodayPickDTO[];
}

interface CheckedOddsState {
  found: boolean;
  message?: string;
  bestOddsA?: { price: number; bookmaker: string } | null;
  bestOddsB?: { price: number; bookmaker: string } | null;
  pinnacleLine?: {
    bookmaker: string;
    oddsTeamA: number;
    oddsTeamB: number;
  } | null;
  bookmakers?: Array<{
    bookmaker: string;
    oddsTeamA: number;
    oddsTeamB: number;
  }>;
  cached?: boolean;
  apiCallsUsed?: number;
}

export function TodayPicksSimple() {
  const [data, setData] = useState<TodayPicksResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [syncingHistory, setSyncingHistory] = useState<boolean>(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [checkedOdds, setCheckedOdds] = useState<
    Record<string, CheckedOddsState>
  >({});

  async function loadPicks(forceRefresh = false) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/picks/today${forceRefresh ? "?refresh=1" : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error("โหลดรายการแข่งไม่สำเร็จ");
      const json = (await res.json()) as TodayPicksResponse;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "เกิดข้อผิดพลาด");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPicks(false);
  }, []);

  async function handleSyncDeepHistory() {
    setSyncingHistory(true);
    setSyncNotice(null);
    try {
      const res = await fetch("/api/integrations/sync-history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pages: 5 }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        inserted?: number;
        totalStored?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "ซิงค์ประวัติไม่สำเร็จ");
      }
      setSyncNotice(
        `ซิงค์ประวัติเพิ่ม ${json.inserted ?? 0} แมตช์ (สะสมในฐานข้อมูลทั้งหมด ${json.totalStored ?? 0} แมตช์)`
      );
      await loadPicks(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ซิงค์ประวัติไม่สำเร็จ");
    } finally {
      setSyncingHistory(false);
    }
  }

  async function handleCheckLiveEv(pick: TodayPickDTO) {
    setCheckingId(pick.id);
    try {
      const res = await fetch("/api/integrations/fetch-match-odds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamAName: pick.teamAName,
          teamATag: pick.teamATag,
          teamBName: pick.teamBName,
          teamBTag: pick.teamBTag,
          forceRefresh: false,
        }),
      });

      const json = (await res.json()) as CheckedOddsState & { error?: string };
      if (!res.ok) {
        setCheckedOdds((prev) => ({
          ...prev,
          [pick.id]: {
            found: false,
            message: json.error ?? "เช็กราคาไม่สำเร็จ",
          },
        }));
        return;
      }

      setCheckedOdds((prev) => ({ ...prev, [pick.id]: json }));
    } catch {
      setCheckedOdds((prev) => ({
        ...prev,
        [pick.id]: { found: false, message: "เชื่อมต่อ OddsPapi ไม่สำเร็จ" },
      }));
    } finally {
      setCheckingId(null);
    }
  }

  const bt = data?.backtest;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Clean Header + Trust Accuracy Strip */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
            🔥 แมตช์ Valorant ที่กำลังจะแข่ง
          </h2>
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            {data && data.historicalSampleSize > 0 && (
              <span className="badge badge-sm bg-cyan-500/15 border-cyan-500/40 text-cyan-300 font-mono">
                ฐานข้อมูล {data.historicalSampleSize} แมตช์
              </span>
            )}
            {data && (data.vlrPlayersTracked ?? 0) > 0 && (
              <span className="badge badge-sm bg-purple-500/15 border-purple-500/40 text-purple-300 font-mono">
                VLR ผู้เล่น {data.vlrPlayersTracked} คน
              </span>
            )}
            {bt && bt.highConfidenceMatches >= 10 && (
              <span className="badge badge-sm bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-mono">
                แม่นยำย้อนหลัง (คู่ชัด): {bt.highConfidenceAccuracyPct}% (
                {bt.highConfidenceMatches} แมตช์)
              </span>
            )}
            {bt && bt.evaluatedMatches >= 10 && bt.highConfidenceMatches < 10 && (
              <span className="badge badge-sm bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-mono">
                แม่นยำย้อนหลัง: {bt.overallAccuracyPct}% ({bt.evaluatedMatches}{" "}
                แมตช์)
              </span>
            )}
            {bt && bt.evaluatedMatches >= 20 && (
              <span
                title={`Brier Score: ${bt.brierScore} → ${bt.calibratedBrierScore} (Calibrated)`}
                className="badge badge-sm bg-amber-500/15 border-amber-500/40 text-amber-300 font-mono"
              >
                🎯 Auto-Calibrated (α={bt.calibrationAlpha.toFixed(2)})
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingHistory}
            onClick={() => void handleSyncDeepHistory()}
            className="btn btn-xs sm:btn-sm btn-outline border-cyan-500/50 text-cyan-300 hover:bg-cyan-500/10"
          >
            {syncingHistory ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              "📥 ซิงค์ประวัติ 500 แมตช์"
            )}
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPicks(true)}
            className="btn btn-xs sm:btn-sm btn-outline border-slate-700 text-slate-200 hover:border-cyan-400"
          >
            {loading ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              "↻ อัปเดต"
            )}
          </button>
        </div>
      </div>

      {syncNotice && (
        <div className="alert alert-success text-slate-950 font-semibold text-xs py-2.5">
          <span>✅ {syncNotice}</span>
        </div>
      )}

      {error && (
        <div className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}

      {loading && !data && (
        <div className="py-16 flex flex-col items-center justify-center gap-3">
          <span className="loading loading-spinner loading-lg text-emerald-400" />
          <span className="text-sm text-slate-400">
            กำลังคำนวณ Elo, ฟอร์มล่าสุด, Map Pool และ H2H...
          </span>
        </div>
      )}

      {data && data.picks.length === 0 && !loading && (
        <div className="card bg-base-200/80 border border-slate-800">
          <div className="card-body py-12 text-center text-slate-400">
            ตอนนี้ยังไม่มีคู่แข่ง Valorant ที่กำลังจะแข่ง
          </div>
        </div>
      )}

      {/* Ultra-Simple Pick Cards */}
      {data && data.picks.length > 0 && (
        <div className="space-y-4">
          {data.picks.map((pick) => {
            const isPickA = pick.recommendedSide === "A";
            const isPickB = pick.recommendedSide === "B";
            const isSkip = pick.recommendedSide === "SKIP";
            const isStrong = pick.signalTier === "STRONG_PICK";
            const pickedProb = isPickA
              ? pick.winProbA
              : isPickB
                ? pick.winProbB
                : 0.5;
            const pickedMinOdds = isPickA
              ? pick.minGoodOddsA
              : isPickB
                ? pick.minGoodOddsB
                : 0;

            const liveOdds = checkedOdds[pick.id];

            // Compute Pinnacle No-Vig Sharp Market Consensus + Trap Alert
            let evVerdict: {
              evPct: number;
              price: number;
              bookmaker: string;
              isPlusEv: boolean;
              isTrap: boolean;
              marketProbPct: number | null;
            } | null = null;

            if (liveOdds?.found && !isSkip) {
              const best = isPickA ? liveOdds.bestOddsA : liveOdds.bestOddsB;
              const sharpRefA =
                liveOdds.pinnacleLine?.oddsTeamA ?? liveOdds.bestOddsA?.price;
              const sharpRefB =
                liveOdds.pinnacleLine?.oddsTeamB ?? liveOdds.bestOddsB?.price;

              const noVig =
                sharpRefA && sharpRefB
                  ? calculateNoVigProbabilities(sharpRefA, sharpRefB)
                  : null;
              const sharpProb = noVig
                ? isPickA
                  ? noVig.probA
                  : noVig.probB
                : null;

              if (best && best.price > 1) {
                const evPct = calculateEvPercent(pickedProb, best.price);
                // Trap Alert if our model is > 14% higher than sharp market consensus
                const isTrap =
                  sharpProb !== null && pickedProb - sharpProb > 0.14;
                evVerdict = {
                  evPct,
                  price: best.price,
                  bookmaker: best.bookmaker,
                  isPlusEv: evPct > 0 && !isTrap,
                  isTrap,
                  marketProbPct:
                    sharpProb !== null ? Math.round(sharpProb * 100) : null,
                };
              }
            }

            return (
              <div
                key={pick.id}
                className={`card shadow-xl border transition-all ${
                  evVerdict?.isTrap
                    ? "bg-base-200/90 border-rose-500/70"
                    : isStrong
                      ? "bg-base-200/95 border-emerald-400/70"
                      : !isSkip
                        ? "bg-base-200/90 border-emerald-500/35"
                        : "bg-base-200/70 border-slate-800"
                }`}
              >
                <div className="card-body p-4 sm:p-5 gap-3.5">
                  {/* Top Info */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {pick.status === "LIVE" ? (
                        <span className="badge badge-sm badge-error font-bold animate-pulse">
                          🔴 กำลังแข่ง
                        </span>
                      ) : (
                        <span className="badge badge-sm bg-slate-800 border-slate-700 text-slate-300 font-mono">
                          ⏰{" "}
                          {new Date(pick.scheduledAt).toLocaleString("th-TH", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      )}
                      <span className="badge badge-sm badge-primary font-mono">
                        {pick.format}
                      </span>
                      {pick.usedPostVeto && (
                        <span className="badge badge-sm bg-cyan-500/20 border-cyan-400/50 text-cyan-300 font-mono">
                          🗺️ POST-VETO
                        </span>
                      )}
                    </div>

                    <span className="text-slate-400 truncate max-w-[260px]">
                      {pick.tournament}
                    </span>
                  </div>

                  {/* Roster / Stand-in Warnings */}
                  {pick.warnings.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {pick.warnings.map((w, idx) => (
                        <span
                          key={idx}
                          className="badge badge-sm bg-amber-500/20 border-amber-500/50 text-amber-200 font-semibold"
                        >
                          {w}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Teams Row */}
                  <div className="grid grid-cols-11 items-center gap-2">
                    <div
                      className={`col-span-5 rounded-xl p-3 border ${
                        isPickA
                          ? "bg-emerald-950/50 border-emerald-500/70"
                          : "bg-base-300/60 border-slate-800"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`text-base sm:text-lg font-extrabold truncate ${
                            isPickA ? "text-emerald-400" : "text-slate-200"
                          }`}
                        >
                          {pick.teamAName}
                        </span>
                        {isPickA && (
                          <span className="badge badge-xs badge-success text-slate-950 font-bold shrink-0">
                            เลือกฝั่งนี้
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono text-slate-400 mt-1">
                        โอกาสชนะ {(pick.winProbA * 100).toFixed(0)}% · Elo{" "}
                        {pick.eloA}
                      </div>
                      {pick.formA && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {pick.formA}
                        </div>
                      )}
                    </div>

                    <div className="col-span-1 text-center text-xs font-mono font-bold text-slate-500">
                      VS
                    </div>

                    <div
                      className={`col-span-5 rounded-xl p-3 border text-right ${
                        isPickB
                          ? "bg-emerald-950/50 border-emerald-500/70"
                          : "bg-base-300/60 border-slate-800"
                      }`}
                    >
                      <div className="flex items-center justify-end gap-1">
                        {isPickB && (
                          <span className="badge badge-xs badge-success text-slate-950 font-bold shrink-0">
                            เลือกฝั่งนี้
                          </span>
                        )}
                        <span
                          className={`text-base sm:text-lg font-extrabold truncate ${
                            isPickB ? "text-emerald-400" : "text-slate-200"
                          }`}
                        >
                          {pick.teamBName}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-400 mt-1">
                        Elo {pick.eloB} · โอกาสชนะ{" "}
                        {(pick.winProbB * 100).toFixed(0)}%
                      </div>
                      {pick.formB && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {pick.formB}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Compact Factor Pills */}
                  {pick.factors.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {pick.factors.map((f, idx) => (
                        <span
                          key={idx}
                          className="badge badge-xs bg-slate-900 border-slate-700 text-slate-300 font-mono"
                        >
                          {f}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Big Clear Verdict Bar */}
                  {!isSkip ? (
                    <div
                      className={`rounded-xl px-4 py-3 border space-y-2 ${
                        evVerdict?.isTrap
                          ? "bg-rose-950/40 border-rose-500/60"
                          : "bg-emerald-500/15 border-emerald-500/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div
                            className={`text-base sm:text-lg font-extrabold ${
                              evVerdict?.isTrap
                                ? "text-rose-300"
                                : "text-emerald-300"
                            }`}
                          >
                            {evVerdict?.isTrap
                              ? "🚨 ระวังกับดัก — แนะนำข้ามคู่นี้!"
                              : `${isStrong ? "🔥 มั่นใจสูง — " : "👉 "}ควรเลือกเล่น: ${pick.recommendedName} (${(pickedProb * 100).toFixed(0)}%)`}
                          </div>
                          <div className="text-xs text-slate-300 mt-0.5">
                            {pick.reason}
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1">
                          <span
                            className={`badge badge-sm font-semibold ${
                              pick.confidence === "สูง"
                                ? "badge-success text-slate-950"
                                : pick.confidence === "ปานกลาง"
                                  ? "badge-warning text-slate-950"
                                  : "badge-error text-white"
                            }`}
                          >
                            ความมั่นใจ: {pick.confidence}
                          </span>
                          <span className="text-[11px] font-mono text-emerald-200">
                            คุ้มเล่นถ้าราคา ≥ {pickedMinOdds.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {/* Optional 1-Click Pinnacle No-Vig +EV Check */}
                      {data.oddsPapiEnabled && (
                        <div className="pt-2 border-t border-slate-700/50 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {evVerdict ? (
                              <div
                                className={`text-xs font-semibold ${
                                  evVerdict.isTrap
                                    ? "text-rose-300"
                                    : evVerdict.isPlusEv
                                      ? "text-emerald-300"
                                      : "text-rose-300"
                                }`}
                              >
                                {evVerdict.isTrap
                                  ? `🚨 ตลาดให้โอกาสชนะแค่ ${evVerdict.marketProbPct}% (ต่างจากโมเดลมาก — อาจมีตัวจริงไม่ลง) ราคา ${evVerdict.price.toFixed(2)} แนะนำข้าม!`
                                  : evVerdict.isPlusEv
                                    ? `✅ ยืนยัน +EV (+${evVerdict.evPct.toFixed(1)}%) — คุ้มเล่นจริง @ ${evVerdict.price.toFixed(2)} (${evVerdict.bookmaker})`
                                    : `⚠️ ทีมนี้น่าชนะ แต่ราคาแพงเกิน (-EV ${evVerdict.evPct.toFixed(1)}% @ ${evVerdict.price.toFixed(2)} · ${evVerdict.bookmaker}) — แนะนำข้าม!`}
                              </div>
                            ) : liveOdds && !liveOdds.found ? (
                              <span className="text-xs text-amber-300">
                                {liveOdds.message ?? "ยังไม่พบราคาเปิดใน OddsPapi"}
                              </span>
                            ) : liveOdds?.found &&
                              (liveOdds.bookmakers?.length ?? 0) === 0 ? (
                              <span className="text-xs text-amber-300">
                                ยังไม่มีราคาจากเจ้ามือ Esports หลัก (GG.bet / Pinnacle / Bet365) เปิดสำหรับคู่นี้
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                กดเช็กราคาจาก GG.bet / Pinnacle / Bet365 (1 req)
                              </span>
                            )}

                            <button
                              type="button"
                              disabled={checkingId === pick.id}
                              onClick={() => void handleCheckLiveEv(pick)}
                              className="btn btn-xs btn-outline border-amber-400/50 text-amber-300 hover:bg-amber-500/10"
                            >
                              {checkingId === pick.id ? (
                                <span className="loading loading-spinner loading-xs" />
                              ) : liveOdds ? (
                                "↻ เช็กราคาใหม่"
                              ) : (
                                "⚡ เช็กราคาจริง (+EV)"
                              )}
                            </button>
                          </div>

                          {/* Bookmaker Price Comparison Chips (0 extra API calls) */}
                          {liveOdds?.bookmakers &&
                            liveOdds.bookmakers.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                                {liveOdds.bookmakers.slice(0, 5).map((b) => (
                                  <span
                                    key={b.bookmaker}
                                    className={`badge badge-xs ${
                                      b.bookmaker
                                        .toLowerCase()
                                        .includes("ggbet") ||
                                      b.bookmaker
                                        .toLowerCase()
                                        .includes("pinnacle")
                                        ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-200"
                                        : "bg-slate-900 border-slate-700 text-slate-300"
                                    }`}
                                  >
                                    {b.bookmaker}: {b.oddsTeamA.toFixed(2)} /{" "}
                                    {b.oddsTeamB.toFixed(2)}
                                  </span>
                                ))}
                              </div>
                            )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl px-4 py-2.5 bg-slate-900/80 border border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-slate-300">
                          ⚖️ คู่นี้สูสีมาก / ความเสี่ยงสูง — แนะนำข้าม
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {pick.reason}
                        </div>
                      </div>
                      <span className="badge badge-sm badge-ghost text-slate-400">
                        ข้าม
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {/* System Prediction Track Record (Auto-Logged & Auto-Settled) */}
      {data?.trackRecord && data.trackRecord.logs.length > 0 && (
        <section className="card bg-base-200/85 border border-slate-800 shadow-xl">
          <div className="card-body p-4 sm:p-5 gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-100">
                  📜 สถิติผลงานฟันธงของระบบ (จดและตรวจผลอัตโนมัติ)
                </h3>
                <p className="text-xs text-slate-400">
                  บันทึกทุกคู่ที่ระบบแนะนำไว้ก่อนแข่ง และตรวจผลจริงให้อัตโนมัติหลังแข่งจบ
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                {data.trackRecord.summary.settled > 0 && (
                  <span className="badge badge-md bg-emerald-500/20 border-emerald-500/50 text-emerald-300 font-bold">
                    ถูก {data.trackRecord.summary.correct} /{" "}
                    {data.trackRecord.summary.settled} คู่ (
                    {data.trackRecord.summary.accuracyPct}%)
                  </span>
                )}
                {data.trackRecord.summary.pending > 0 && (
                  <span className="badge badge-md badge-ghost text-slate-300">
                    รอผล {data.trackRecord.summary.pending} คู่
                  </span>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-base-300/50 overflow-hidden">
              {data.trackRecord.logs.map((log) => (
                <div
                  key={log.id}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm hover:bg-slate-900/50"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-bold text-slate-100">
                      {log.teamAName}{" "}
                      <span className="text-slate-500 font-mono text-xs">
                        VS
                      </span>{" "}
                      {log.teamBName}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-cyan-300 font-semibold">
                      เลือก {log.predictedTeamName}{" "}
                      <span className="font-mono text-xs text-slate-400">
                        ({(log.predictedProb * 100).toFixed(0)}%)
                      </span>
                    </span>
                    <span
                      className={`badge badge-xs font-semibold ${
                        log.confidence === "สูง"
                          ? "badge-success text-slate-950"
                          : log.confidence === "ปานกลาง"
                            ? "badge-warning text-slate-950"
                            : "badge-error text-white"
                      }`}
                    >
                      ความมั่นใจ: {log.confidence}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {log.scoreSummary && (
                      <span className="font-mono text-xs text-slate-400">
                        ({log.scoreSummary})
                      </span>
                    )}
                    {log.status === "CORRECT" && (
                      <span className="badge badge-sm badge-success text-slate-950 font-bold">
                        ✅ ระบบถูก
                      </span>
                    )}
                    {log.status === "WRONG" && (
                      <span className="badge badge-sm badge-error text-white font-bold">
                        ❌ ระบบผิด
                      </span>
                    )}
                    {log.status === "PENDING" && (
                      <span className="badge badge-sm bg-slate-800 border-slate-700 text-amber-300">
                        ⏳ รอผลแข่ง
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
