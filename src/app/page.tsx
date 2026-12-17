import { Suspense } from "react";
import { connection } from "next/server";
import { DashboardApp } from "@/components/DashboardApp";
import { calculatePaperTradingSummary } from "@/lib/math-engine";
import { prisma } from "@/lib/prisma";
import type { BetSimulationDTO, MatchDTO, TeamDTO } from "@/types/analytics";

async function DashboardLoader() {
  await connection();
  const [teamsRaw, matchesRaw, simulationsRaw] = await Promise.all([
    prisma.team.findMany({
      include: {
        mapStats: {
          orderBy: { mapName: "asc" },
        },
      },
      orderBy: { eloRating: "desc" },
    }),
    prisma.match.findMany({
      include: {
        teamA: { select: { id: true, name: true, tag: true, region: true } },
        teamB: { select: { id: true, name: true, tag: true, region: true } },
      },
      orderBy: { scheduledAt: "desc" },
    }),
    prisma.betSimulation.findMany({
      include: {
        selectedTeam: { select: { id: true, name: true, tag: true } },
        match: {
          select: {
            id: true,
            format: true,
            tournament: true,
            scheduledAt: true,
            teamA: { select: { id: true, name: true, tag: true } },
            teamB: { select: { id: true, name: true, tag: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const teams: TeamDTO[] = teamsRaw.map((t) => ({
    ...t,
    updatedAt: t.updatedAt.toISOString(),
  }));

  const matches: MatchDTO[] = matchesRaw.map((m) => ({
    ...m,
    scheduledAt: m.scheduledAt.toISOString(),
  }));

  const simulations: BetSimulationDTO[] = simulationsRaw.map((s) => ({
    ...s,
    createdAt: s.createdAt.toISOString(),
    match: {
      ...s.match,
      scheduledAt: s.match.scheduledAt.toISOString(),
    },
  }));

  const summary = calculatePaperTradingSummary(simulations);

  return (
    <DashboardApp
      initialTeams={teams}
      initialMatches={matches}
      initialSimulations={simulations}
      initialSummary={summary}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#090d16]">
          <div className="flex flex-col items-center gap-3">
            <span className="loading loading-spinner loading-lg text-primary" />
            <span className="text-xs font-mono text-slate-400">
              Loading VCT +EV Analytics...
            </span>
          </div>
        </div>
      }
    >
      <DashboardLoader />
    </Suspense>
  );
}
