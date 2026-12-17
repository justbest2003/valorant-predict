import { getCached, setCached } from "@/lib/cache";

const VLRGGAPI_BASE = "https://vlrggapi.vercel.app/stats";
const VLR_REGIONS = ["na", "eu", "ap", "kr", "cn"] as const;
const VLR_CACHE_KEY = "vlrggapi:stats:60d";
const VLR_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface VlrPlayerStat {
  name: string;
  org: string;
  rounds: number;
  rating: number;
  acs: number;
  kd: number;
  kast: number; // 0..100
  adr: number;
}

export interface TeamFirepowerProfile {
  teamTag: string;
  playerCount: number;
  totalRounds: number;
  avgRating: number;
  avgAcs: number;
  avgKd: number;
  avgKast: number;
  avgAdr: number;
  /** Composite firepower score centered around 1.00 */
  firepowerIndex: number;
}

export interface VlrFirepowerIndex {
  byPlayerName: Record<string, VlrPlayerStat>;
  byTeamTag: Record<string, TeamFirepowerProfile>;
  totalPlayers: number;
  fetchedAt: string;
}

interface RawVlrSegment {
  player?: string;
  org?: string;
  rounds_played?: string;
  rating?: string;
  average_combat_score?: string;
  kill_deaths?: string;
  kill_assists_survived_traded?: string;
  average_damage_per_round?: string;
  kills_per_round?: string;
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeTag(tag: string): string {
  return tag.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function parseNum(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const cleaned = raw.replace(/[^0-9.\-]/g, "");
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Parses a vlrggapi segment, automatically handling both the current 1-column
 * shifted layout (where `average_combat_score` holds Rating ~1.05 and
 * `kill_deaths` holds ACS ~210) and the unshifted layout.
 */
function parseSegment(seg: RawVlrSegment): VlrPlayerStat | null {
  const name = seg.player?.trim();
  if (!name) return null;

  const org = seg.org && seg.org !== "N/A" ? normalizeTag(seg.org) : "";
  const rawAcsCol = parseNum(seg.average_combat_score, 0);
  const rawRatingCol = parseNum(seg.rating, 0);

  let rounds: number;
  let rating: number;
  let acs: number;
  let kd: number;
  let kast: number;
  let adr: number;

  if (rawAcsCol > 0 && rawAcsCol < 5 && rawRatingCol >= 10) {
    // Shifted schema (current vlrggapi layout after VLR added Maps column)
    rounds = Math.round(rawRatingCol);
    rating = rawAcsCol;
    acs = parseNum(seg.kill_deaths, 200);
    kd = parseNum(seg.kill_assists_survived_traded, 1.0);
    kast = parseNum(seg.average_damage_per_round, 71);
    adr = parseNum(seg.kills_per_round, 130);
  } else {
    // Standard unshifted schema
    rounds = Math.round(parseNum(seg.rounds_played, 0));
    rating = rawRatingCol;
    acs = rawAcsCol;
    kd = parseNum(seg.kill_deaths, 1.0);
    kast = parseNum(seg.kill_assists_survived_traded, 71);
    adr = parseNum(seg.average_damage_per_round, 130);
  }

  if (rounds < 20 || rating <= 0 || rating > 3 || acs < 50 || acs > 500) {
    return null;
  }

  return {
    name,
    org,
    rounds,
    rating,
    acs,
    kd,
    kast,
    adr,
  };
}

function buildTeamProfile(
  label: string,
  players: VlrPlayerStat[]
): TeamFirepowerProfile | undefined {
  if (players.length === 0) return undefined;
  const active5 = [...players].sort((a, b) => b.rounds - a.rounds).slice(0, 5);
  const totalRounds = active5.reduce((s, p) => s + p.rounds, 0);
  if (totalRounds === 0) return undefined;

  const wAvg = (getter: (p: VlrPlayerStat) => number) =>
    active5.reduce((s, p) => s + getter(p) * p.rounds, 0) / totalRounds;

  const avgRating = wAvg((p) => p.rating);
  const avgAcs = wAvg((p) => p.acs);
  const avgKd = wAvg((p) => p.kd);
  const avgKast = wAvg((p) => p.kast);
  const avgAdr = wAvg((p) => p.adr);

  // Composite Firepower Index centered around 1.00
  const firepowerIndex =
    0.5 * avgRating + 0.25 * (avgAcs / 200) + 0.25 * (avgKast / 71);

  return {
    teamTag: label,
    playerCount: active5.length,
    totalRounds,
    avgRating: Number(avgRating.toFixed(2)),
    avgAcs: Math.round(avgAcs),
    avgKd: Number(avgKd.toFixed(2)),
    avgKast: Math.round(avgKast),
    avgAdr: Math.round(avgAdr),
    firepowerIndex: Number(firepowerIndex.toFixed(3)),
  };
}

/**
 * Fetches 60-day global Valorant pro player stats via the public vlrggapi
 * REST JSON API across NA/EU/AP/KR/CN (free, cached 12h).
 */
export async function fetchVlrTeamFirepower(
  forceRefresh = false
): Promise<VlrFirepowerIndex> {
  if (!forceRefresh) {
    const cached = getCached<VlrFirepowerIndex>(VLR_CACHE_KEY);
    if (cached) return cached.value;
  }

  try {
    const responses = await Promise.all(
      VLR_REGIONS.map(async (reg) => {
        try {
          const res = await fetch(
            `${VLRGGAPI_BASE}?region=${reg}&timespan=60`,
            { cache: "no-store" }
          );
          if (!res.ok) return [] as RawVlrSegment[];
          const json = (await res.json()) as {
            data?: { segments?: RawVlrSegment[] };
          };
          return Array.isArray(json?.data?.segments)
            ? json.data.segments
            : [];
        } catch {
          return [] as RawVlrSegment[];
        }
      })
    );

    const byPlayerName: Record<string, VlrPlayerStat> = {};
    const orgGroups = new Map<string, VlrPlayerStat[]>();

    for (const seg of responses.flat()) {
      const parsed = parseSegment(seg);
      if (!parsed) continue;
      const pKey = normalizeKey(parsed.name);
      if (!pKey) continue;

      const existing = byPlayerName[pKey];
      if (!existing || parsed.rounds > existing.rounds) {
        byPlayerName[pKey] = parsed;
      }

      if (parsed.org) {
        const list = orgGroups.get(parsed.org) ?? [];
        list.push(parsed);
        orgGroups.set(parsed.org, list);
      }
    }

    const byTeamTag: Record<string, TeamFirepowerProfile> = {};
    for (const [org, list] of orgGroups.entries()) {
      const prof = buildTeamProfile(org, list);
      if (prof) byTeamTag[org] = prof;
    }

    const result: VlrFirepowerIndex = {
      byPlayerName,
      byTeamTag,
      totalPlayers: Object.keys(byPlayerName).length,
      fetchedAt: new Date().toISOString(),
    };

    if (result.totalPlayers > 0) {
      setCached(VLR_CACHE_KEY, result, VLR_TTL_MS);
    }

    return result;
  } catch {
    return {
      byPlayerName: {},
      byTeamTag: {},
      totalPlayers: 0,
      fetchedAt: new Date().toISOString(),
    };
  }
}

/**
 * Looks up a team's VLR Firepower profile by matching its active roster player
 * names first (most accurate), falling back to team tag.
 */
export function lookupVlrTeamFirepower(
  index: VlrFirepowerIndex,
  teamTag: string,
  teamName: string,
  rosterNames: string[] = []
): TeamFirepowerProfile | undefined {
  if (rosterNames.length > 0) {
    const matchedPlayers: VlrPlayerStat[] = [];
    for (const rawName of rosterNames) {
      const p = index.byPlayerName[normalizeKey(rawName)];
      if (p) matchedPlayers.push(p);
    }
    if (matchedPlayers.length >= 2) {
      return buildTeamProfile(normalizeTag(teamTag), matchedPlayers);
    }
  }

  const normTag = normalizeTag(teamTag);
  if (normTag && index.byTeamTag[normTag]) {
    return index.byTeamTag[normTag];
  }

  const firstWord = normalizeTag(teamName.split(/\s+/)[0] ?? "");
  if (firstWord && index.byTeamTag[firstWord]) {
    return index.byTeamTag[firstWord];
  }

  return undefined;
}
