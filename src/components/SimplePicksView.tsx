"use client";

import {
  calculateConfidenceLevel,
  calculateSeriesWinProbability,
  evaluateMatchSide,
  type SeriesFormat,
} from "@/lib/math-engine";
import type { MatchDTO, TeamDTO } from "@/types/analytics";

interface SimplePicksViewProps {
  teams: TeamDTO[];
  matches: MatchDTO[];
  teamA: TeamDTO;
  teamB: TeamDTO;
  format: SeriesFormat;
  oddsA: string;
  oddsB: string;
  bankroll: string;
  loggingTeamId: string | null;
  onTeamAChange: (id: string) => void;
  onTeamBChange: (id: string) => void;
  onFormatChange: (format: SeriesFormat) => void;
  onOddsAChange: (val: string) => void;
  onOddsBChange: (val: string) => void;
  onSelectMatchPreset: (match: MatchDTO) => void;
  onLogPaperBet: (params: {
    selectedTeamId: string;
    modelProb: number;
    bookmakerOdds: number;
    modeLabel: string;
  }) => Promise<void>;
  onOpenPostVeto: () => void;
  onOpenLiveFeed: () => void;
}

const FORMATS: SeriesFormat[] = ["BO1", "BO3", "BO5"];

export function SimplePicksView({
  teams,
  matches,
  teamA,
  teamB,
  format,
  oddsA,
  oddsB,
  bankroll,
  loggingTeamId,
  onTeamAChange,
  onTeamBChange,
  onFormatChange,
  onOddsAChange,
  onOddsBChange,
  onSelectMatchPreset,
  onLogPaperBet,
  onOpenPostVeto,
  onOpenLiveFeed,
}: SimplePicksViewProps) {
  const numOddsA = Number(oddsA) || 0;
  const numOddsB = Number(oddsB) || 0;
  const numBankroll = Number(bankroll) || 1000;

  const probA = calculateSeriesWinProbability(
    format,
    [],
    teamA.eloRating,
    teamB.eloRating
  );
  const probB = 1 - probA;

  const evalA = evaluateMatchSide(probA, numOddsA, numBankroll);
  const evalB = evaluateMatchSide(probB, numOddsB, numBankroll);

  const sampleA = teamA.mapStats.reduce((s, m) => s + m.matchesPlayed, 0);
  const sampleB = teamB.mapStats.reduce((s, m) => s + m.matchesPlayed, 0);
  const confidence = calculateConfidenceLevel(Math.min(sampleA, sampleB));
  const hasEnoughData = Math.min(sampleA, sampleB) > 0;

  // Determine the single clearest recommendation
  let verdict:
    | {
        type: "PICK";
        team: TeamDTO;
        opponent: TeamDTO;
        odds: number;
        evalData: typeof evalA;
      }
    | { type: "LOW_DATA" }
    | { type: "SKIP" };

  if (!hasEnoughData) {
    verdict = { type: "LOW_DATA" };
  } else if (evalA.isPositiveEv && (!evalB.isPositiveEv || evalA.evPercent >= evalB.evPercent)) {
    verdict = {
      type: "PICK",
      team: teamA,
      opponent: teamB,
      odds: numOddsA,
      evalData: evalA,
    };
  } else if (evalB.isPositiveEv) {
    verdict = {
      type: "PICK",
      team: teamB,
      opponent: teamA,
      odds: numOddsB,
      evalData: evalB,
    };
  } else {
    verdict = { type: "SKIP" };
  }

  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const activeMatches = matches.filter((m) => m.status !== "CANCELLED");

  return (
    <div className="space-y-5">
      {/* 1. Simple Quick-Check Box */}
      <div className="card bg-base-200/90 border border-slate-800 shadow-2xl">
        <div className="card-body p-5 sm:p-6 gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-100">
                🎯 เช็กคู่แข่งแบบเร็ว (ดูฝั่งที่ควรเลือกทันที)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                เลือกทีม 2 ฝั่ง + ใส่ราคาจากเว็บเจ้ามือ ระบบจะฟันธงให้เลยว่า{" "}
                <strong className="text-emerald-400">ควรเลือกฝั่งไหน</strong>{" "}
                หรือ <strong className="text-slate-300">ควรข้าม</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenLiveFeed}
              className="btn btn-xs btn-outline border-cyan-500/50 text-cyan-300"
            >
              ⚡ ดึงแมตช์สด (Live API)
            </button>
          </div>

          {/* Minimal 1-Row Input */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-3 form-control">
              <label className="label py-1">
                <span className="label-text text-xs text-cyan-400 font-semibold">
                  ฝั่ง A
                </span>
              </label>
              <select
                className="select select-sm select-bordered bg-base-300 border-slate-700"
                value={teamA.id}
                onChange={(e) => onTeamAChange(e.target.value)}
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id} disabled={t.id === teamB.id}>
                    {t.tag} — {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2 form-control">
              <label className="label py-1">
                <span className="label-text text-xs text-slate-400">
                  ราคาฝั่ง A
                </span>
              </label>
              <input
                type="number"
                min="1.01"
                step="0.01"
                value={oddsA}
                onChange={(e) => onOddsAChange(e.target.value)}
                className="input input-sm input-bordered bg-base-300 border-slate-700 font-mono tabular-nums"
              />
            </div>

            <div className="md:col-span-3 form-control">
              <label className="label py-1">
                <span className="label-text text-xs text-rose-400 font-semibold">
                  ฝั่ง B
                </span>
              </label>
              <select
                className="select select-sm select-bordered bg-base-300 border-slate-700"
                value={teamB.id}
                onChange={(e) => onTeamBChange(e.target.value)}
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id} disabled={t.id === teamA.id}>
                    {t.tag} — {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2 form-control">
              <label className="label py-1">
                <span className="label-text text-xs text-slate-400">
                  ราคาฝั่ง B
                </span>
              </label>
              <input
                type="number"
                min="1.01"
                step="0.01"
                value={oddsB}
                onChange={(e) => onOddsBChange(e.target.value)}
                className="input input-sm input-bordered bg-base-300 border-slate-700 font-mono tabular-nums"
              />
            </div>

            <div className="md:col-span-2 form-control">
              <label className="label py-1">
                <span className="label-text text-xs text-slate-400">รูปแบบ</span>
              </label>
              <div className="join w-full">
                {FORMATS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onFormatChange(f)}
                    className={`btn btn-sm join-item flex-1 px-1 ${
                      format === f
                        ? "btn-primary text-white"
                        : "bg-base-300 border-slate-700 text-slate-300"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Giant Clear Verdict Banner */}
          {verdict.type === "PICK" && (
            <div className="rounded-xl p-5 bg-emerald-950/40 border-2 border-emerald-500/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="badge badge-success text-slate-950 font-bold font-mono">
                    ✅ แนะนำเลือกฝั่งนี้
                  </span>
                  <span className="badge badge-outline border-emerald-400/50 text-emerald-300 font-mono">
                    ความคุ้มค่า +{verdict.evalData.evPercent.toFixed(1)}% EV
                  </span>
                  <span className="badge badge-ghost text-xs font-mono">
                    ความมั่นใจ: {confidence.level}
                  </span>
                </div>

                <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                  เลือก{" "}
                  <span className="text-emerald-400">
                    {verdict.team.name} ({verdict.team.tag})
                  </span>{" "}
                  <span className="font-mono text-xl text-slate-300">
                    @ {verdict.odds.toFixed(2)}
                  </span>
                </div>

                <p className="text-sm text-slate-300">
                  โมเดลประเมินโอกาสชนะ{" "}
                  <strong className="text-white font-mono">
                    {(verdict.evalData.modelProb * 100).toFixed(1)}%
                  </strong>{" "}
                  (ราคาที่ควรจะเป็น{" "}
                  <span className="font-mono text-cyan-300">
                    {verdict.evalData.fairOdds.toFixed(2)}
                  </span>
                  ) แต่เจ้ามือให้ถึง{" "}
                  <span className="font-mono text-emerald-300 font-bold">
                    {verdict.odds.toFixed(2)}
                  </span>{" "}
                  → คุ้มค่าต่อการลงไม้จำลอง{" "}
                  <strong className="text-emerald-400 font-mono">
                    ${verdict.evalData.suggestedStake.toFixed(2)}
                  </strong>
                </p>
              </div>

              <div className="flex flex-col sm:flex-row lg:flex-col gap-2 shrink-0">
                <button
                  type="button"
                  disabled={loggingTeamId === verdict.team.id}
                  onClick={() =>
                    void onLogPaperBet({
                      selectedTeamId: verdict.team.id,
                      modelProb: verdict.evalData.modelProb,
                      bookmakerOdds: verdict.odds,
                      modeLabel: `Simple Pick (${format})`,
                    })
                  }
                  className="btn btn-success text-slate-950 font-bold"
                >
                  {loggingTeamId === verdict.team.id ? (
                    <span className="loading loading-spinner loading-xs" />
                  ) : (
                    `บันทึกจำลอง (${verdict.team.tag})`
                  )}
                </button>
                <button
                  type="button"
                  onClick={onOpenPostVeto}
                  className="btn btn-xs btn-ghost text-slate-300"
                >
                  เช็กหลังเลือกแผนที่ (Post-Veto) →
                </button>
              </div>
            </div>
          )}

          {verdict.type === "SKIP" && (
            <div className="rounded-xl p-5 bg-slate-900/90 border border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <span className="badge badge-ghost font-mono text-slate-300">
                  ⛔ ไม่แนะนำให้เล่นคู่นี้ (NO BET)
                </span>
                <div className="text-xl font-bold text-slate-100">
                  ข้ามคู่นี้ไปก่อน — ราคาเจ้ามือทั้ง 2 ฝั่งยังไม่คุ้มค่า
                </div>
                <p className="text-sm text-slate-400">
                  จะเริ่มคุ้มเล่นเมื่อ:{" "}
                  <strong className="text-cyan-400 font-mono">
                    {teamA.tag} ≥ {(evalA.fairOdds * 1.03).toFixed(2)}
                  </strong>{" "}
                  หรือ{" "}
                  <strong className="text-rose-400 font-mono">
                    {teamB.tag} ≥ {(evalB.fairOdds * 1.03).toFixed(2)}
                  </strong>{" "}
                  (หรือรอดูตอนประกาศ Map Veto)
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenPostVeto}
                className="btn btn-sm btn-outline border-slate-600 text-slate-200 shrink-0"
              >
                เช็กหลัง Map Veto →
              </button>
            </div>
          )}

          {verdict.type === "LOW_DATA" && (
            <div className="rounded-xl p-5 bg-amber-950/30 border border-amber-500/50 space-y-1.5">
              <span className="badge badge-warning text-slate-950 font-bold font-mono">
                ⚠️ ข้อมูลทีมยังไม่พอ (LOW DATA)
              </span>
              <div className="text-lg font-bold text-amber-200">
                ยังฟันธงไม่ได้ — ทีมที่เลือกเพิ่งถูกเพิ่มเข้ามาและยังไม่มีสถิติแผนที่ในระบบ
              </div>
              <p className="text-xs text-slate-300">
                แนะนำเลือกคู่ที่มีข้อมูลครบจากรายการด้านล่าง (ทีม VCT ที่มีสถิติครบ 7 แผนที่)
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 2. Auto-Scanned Match Cards ("Just Glance & See") */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              📋 สแกนแมตช์ทั้งหมดในระบบ (ดูราคาขั้นต่ำที่คุ้มเล่นได้เลย)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              แค่เทียบ <strong>&ldquo;คุ้มเล่นถ้าราคา ≥ ...&rdquo;</strong>{" "}
              กับราคาบนเว็บเจ้ามือที่คุณดูอยู่ — ถ้าราคาจริงสูงกว่าเลขนี้ แปลว่า{" "}
              <span className="text-emerald-400 font-semibold">+EV น่าเล่น</span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {activeMatches.map((m) => {
            const tA = teamMap.get(m.teamAId);
            const tB = teamMap.get(m.teamBId);
            if (!tA || !tB) return null;

            const pA = calculateSeriesWinProbability(
              m.format,
              [],
              tA.eloRating,
              tB.eloRating
            );
            const pB = 1 - pA;
            const minGoodOddsA = (1 / pA) * 1.03; // >= +3% EV threshold
            const minGoodOddsB = (1 / pB) * 1.03;
            const favorite = pA >= pB ? tA : tB;
            const favProb = Math.max(pA, pB);

            return (
              <div
                key={m.id}
                onClick={() => onSelectMatchPreset(m)}
                className="card bg-base-200/80 border border-slate-800 hover:border-cyan-500/60 cursor-pointer transition-all shadow-lg"
              >
                <div className="card-body p-4 gap-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400 truncate max-w-[220px]">
                      {m.tournament}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="badge badge-xs badge-primary font-mono">
                        {m.format}
                      </span>
                      <span className="badge badge-xs badge-ghost font-mono">
                        {m.status}
                      </span>
                    </div>
                  </div>

                  {/* Teams & Probability Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between font-mono text-sm font-bold">
                      <span className="text-cyan-400">
                        {tA.tag} {(pA * 100).toFixed(0)}%
                      </span>
                      <span className="text-xs font-sans text-slate-400">
                        ทีมเต็ง:{" "}
                        <strong className="text-slate-100">
                          {favorite.tag} ({(favProb * 100).toFixed(0)}%)
                        </strong>
                      </span>
                      <span className="text-rose-400">
                        {(pB * 100).toFixed(0)}% {tB.tag}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full overflow-hidden flex bg-slate-800">
                      <div
                        className="bg-cyan-500"
                        style={{ width: `${(pA * 100).toFixed(1)}%` }}
                      />
                      <div
                        className="bg-rose-500"
                        style={{ width: `${(pB * 100).toFixed(1)}%` }}
                      />
                    </div>
                  </div>

                  {/* Plain-language Action Thresholds */}
                  <div className="grid grid-cols-2 gap-2 text-xs bg-base-300/70 rounded-lg p-2.5 border border-slate-800">
                    <div>
                      <div className="text-slate-400">
                        น่าเล่น <strong className="text-cyan-400">{tA.tag}</strong>{" "}
                        ถ้าราคา
                      </div>
                      <div className="font-mono font-bold text-emerald-400 text-sm">
                        ≥ {minGoodOddsA.toFixed(2)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-slate-400">
                        น่าเล่น <strong className="text-rose-400">{tB.tag}</strong>{" "}
                        ถ้าราคา
                      </div>
                      <div className="font-mono font-bold text-emerald-400 text-sm">
                        ≥ {minGoodOddsB.toFixed(2)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
