import type { MatchFormat, MatchStatus } from "@prisma/client";
import { getCached, setCached } from "@/lib/cache";
import { ACTIVE_VALORANT_MAPS } from "@/lib/math-engine";

const PANDASCORE_BASE_URL = "https://api.pandascore.co";
const PANDASCORE_CACHE_KEY = "pandascore:valorant:matches";
const PANDASCORE_FORM_CACHE_KEY = "pandascore:valorant:recent-form";
const PANDASCORE_HISTORY_CACHE_KEY = "pandascore:valorant:past-history";
const PANDASCORE_TTL_MS = 3 * 60 * 1000; // 3 minutes
const PANDASCORE_FORM_TTL_MS = 10 * 60 * 1000; // 10 minutes
const PANDASCORE_HISTORY_TTL_MS = 30 * 60 * 1000; // 30 minutes

export type TournamentTier = "s" | "a" | "b" | "c" | "d" | "unknown";

export interface TeamRecentForm {
  teamId: number;
  name: string;
  wins: number;
  losses: number;
}

export interface PandaScorePastMatch {
  id: number;
  endedAt: string;
  tier: TournamentTier;
  leagueName: string;
  tournamentName: string;
  isPlayoffs: boolean;
  winnerId: number;
  teamAId: number;
  teamAName: string;
  teamBId: number;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  games: Array<{
    mapName: string | null;
    winnerId: number | null;
  }>;
  rosterA: number[];
  rosterB: number[];
}

export interface PandaScoreMatchDTO {
  externalId: number;
  name: string;
  format: MatchFormat;
  status: MatchStatus;
  scheduledAt: string;
  tournament: string;
  league: string;
  tier: TournamentTier;
  isPlayoffs: boolean;
  streamUrl: string | null;
  teamA: {
    externalId: number;
    name: string;
    tag: string;
    imageUrl: string | null;
    location: string | null;
    roster: number[];
    rosterNames: string[];
  };
  teamB: {
    externalId: number;
    name: string;
    tag: string;
    imageUrl: string | null;
    location: string | null;
    roster: number[];
    rosterNames: string[];
  };
  pickedMaps: string[];
}

export interface PandaScoreFetchResult {
  matches: PandaScoreMatchDTO[];
  cached: boolean;
  fetchedAt: string;
}

interface RawPandaScoreOpponent {
  opponent?: {
    id?: number;
    name?: string;
    acronym?: string | null;
    image_url?: string | null;
    location?: string | null;
  };
}

interface RawPandaScoreGame {
  map?: { name?: string | null } | null;
  winner?: { id?: number | null } | null;
}

interface RawPandaScoreResult {
  team_id?: number;
  score?: number;
}

interface RawPandaScoreTeamEntry {
  id?: number;
  players?: Array<{ id?: number; name?: string }>;
}

interface RawPandaScoreMatch {
  id: number;
  name?: string;
  status?: string;
  scheduled_at?: string | null;
  begin_at?: string | null;
  end_at?: string | null;
  number_of_games?: number | null;
  official_stream_url?: string | null;
  winner_id?: number | null;
  league?: { name?: string } | null;
  serie?: { full_name?: string; name?: string } | null;
  tournament?: { name?: string; tier?: string | null } | null;
  opponents?: RawPandaScoreOpponent[];
  teams?: RawPandaScoreTeamEntry[];
  results?: RawPandaScoreResult[];
  games?: RawPandaScoreGame[];
}

function detectPlayoffs(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("playoff") ||
    lower.includes("final") ||
    lower.includes("masters") ||
    lower.includes("champions") ||
    lower.includes("bracket") ||
    lower.includes("knockout") ||
    lower.includes("elimination")
  );
}

function extractRoster(
  teams: RawPandaScoreTeamEntry[] | undefined,
  teamId?: number
): number[] {
  if (!teams || !teamId) return [];
  const entry = teams.find((t) => t.id === teamId);
  if (!entry?.players) return [];
  return entry.players
    .map((p) => p.id)
    .filter((id): id is number => typeof id === "number" && id > 0);
}

function extractRosterNames(
  teams: RawPandaScoreTeamEntry[] | undefined,
  teamId?: number
): string[] {
  if (!teams || !teamId) return [];
  const entry = teams.find((t) => t.id === teamId);
  if (!entry?.players) return [];
  return entry.players
    .map((p) => p.name?.trim())
    .filter((n): n is string => Boolean(n));
}

function normalizeTier(raw?: string | null, leagueName?: string): TournamentTier {
  const t = raw?.toLowerCase().trim();
  if (t === "s" || t === "a" || t === "b" || t === "c" || t === "d") {
    return t;
  }
  const league = (leagueName ?? "").toLowerCase();
  if (league.includes("champions") || league.includes("masters")) return "s";
  if (
    league.includes("vct") &&
    (league.includes("americas") ||
      league.includes("emea") ||
      league.includes("pacific") ||
      league.includes("cn") ||
      league.includes("china"))
  ) {
    return "a";
  }
  if (league.includes("challengers") || league.includes("ascension")) return "b";
  return "c";
}

export function isPandaScoreConfigured(): boolean {
  return Boolean(process.env.PANDASCORE_API_KEY?.trim());
}

function mapNumberOfGamesToFormat(n?: number | null): MatchFormat {
  if (n === 1) return "BO1";
  if (n === 5) return "BO5";
  return "BO3";
}

function mapPandaScoreStatus(status?: string): MatchStatus {
  if (status === "running") return "LIVE";
  if (status === "finished") return "COMPLETED";
  if (status === "canceled") return "CANCELLED";
  return "UPCOMING";
}

function deriveTeamTag(name: string, acronym?: string | null): string {
  if (acronym && acronym.trim().length > 0) {
    return acronym.trim().toUpperCase().slice(0, 6);
  }
  const letters = name
    .replace(/[^A-Za-z0-9\s]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  if (letters.length >= 2) {
    return letters
      .map((w) => w[0])
      .join("")
      .toUpperCase()
      .slice(0, 5);
  }
  return name.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 4) || "TBD";
}

function normalizeMapName(raw?: string | null): string | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  const match = ACTIVE_VALORANT_MAPS.find((m) => m.toLowerCase() === lower);
  return match ?? null;
}

async function fetchEndpoint(
  path: string,
  token: string
): Promise<RawPandaScoreMatch[]> {
  const res = await fetch(`${PANDASCORE_BASE_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `PandaScore HTTP ${res.status}: ${text.slice(0, 160) || res.statusText}`
    );
  }

  const data = (await res.json()) as unknown;
  return Array.isArray(data) ? (data as RawPandaScoreMatch[]) : [];
}

export async function fetchPandaScoreValorantMatches(
  limit = 15,
  forceRefresh = false
): Promise<PandaScoreMatchDTO[]> {
  const result = await fetchPandaScoreValorantMatchesWithMeta(
    limit,
    forceRefresh
  );
  return result.matches;
}

export async function fetchPandaScoreValorantMatchesWithMeta(
  limit = 15,
  forceRefresh = false
): Promise<PandaScoreFetchResult> {
  const token = process.env.PANDASCORE_API_KEY?.trim();
  if (!token) {
    throw new Error("PANDASCORE_API_KEY is not configured in .env");
  }

  if (!forceRefresh) {
    const cached = getCached<PandaScoreMatchDTO[]>(PANDASCORE_CACHE_KEY);
    if (cached) {
      return {
        matches: cached.value,
        cached: true,
        fetchedAt: new Date(cached.fetchedAt).toISOString(),
      };
    }
  }

  const [running, upcoming] = await Promise.all([
    fetchEndpoint(`/valorant/matches/running?per_page=10`, token),
    fetchEndpoint(
      `/valorant/matches/upcoming?sort=scheduled_at&per_page=${limit}`,
      token
    ),
  ]);

  const combined = [...running, ...upcoming];
  const seen = new Set<number>();
  const normalized: PandaScoreMatchDTO[] = [];

  for (const m of combined) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);

    const oppA = m.opponents?.[0]?.opponent;
    const oppB = m.opponents?.[1]?.opponent;
    if (!oppA?.name || !oppB?.name) continue;

    const leagueName = m.league?.name ?? "Valorant";
    const serieName = m.serie?.full_name || m.serie?.name || "";
    const tournamentPart = m.tournament?.name || "";
    const tournament = [leagueName, serieName || tournamentPart]
      .filter(Boolean)
      .join(" — ");

    const pickedMaps = (m.games ?? [])
      .map((g) => normalizeMapName(g.map?.name))
      .filter((x): x is string => x !== null);

    normalized.push({
      externalId: m.id,
      name: m.name ?? `${oppA.name} vs ${oppB.name}`,
      format: mapNumberOfGamesToFormat(m.number_of_games),
      status: mapPandaScoreStatus(m.status),
      scheduledAt: m.scheduled_at ?? m.begin_at ?? new Date().toISOString(),
      tournament,
      league: leagueName,
      tier: normalizeTier(m.tournament?.tier, leagueName),
      isPlayoffs: detectPlayoffs(`${tournament} ${m.name ?? ""}`),
      streamUrl: m.official_stream_url ?? null,
      teamA: {
        externalId: oppA.id ?? 0,
        name: oppA.name,
        tag: deriveTeamTag(oppA.name, oppA.acronym),
        imageUrl: oppA.image_url ?? null,
        location: oppA.location ?? null,
        roster: extractRoster(m.teams, oppA.id),
        rosterNames: extractRosterNames(m.teams, oppA.id),
      },
      teamB: {
        externalId: oppB.id ?? 0,
        name: oppB.name,
        tag: deriveTeamTag(oppB.name, oppB.acronym),
        imageUrl: oppB.image_url ?? null,
        location: oppB.location ?? null,
        roster: extractRoster(m.teams, oppB.id),
        rosterNames: extractRosterNames(m.teams, oppB.id),
      },
      pickedMaps,
    });
  }

  const saved = setCached(PANDASCORE_CACHE_KEY, normalized, PANDASCORE_TTL_MS);

  return {
    matches: saved.value,
    cached: false,
    fetchedAt: new Date(saved.fetchedAt).toISOString(),
  };
}

/**
 * Fetches last 100 completed Valorant matches from PandaScore (1 request,
 * cached 10 minutes) to build real recent W-L form for every active team.
 */
export async function fetchPandaScoreRecentForm(
  forceRefresh = false
): Promise<Record<number, TeamRecentForm>> {
  const token = process.env.PANDASCORE_API_KEY?.trim();
  if (!token) return {};

  if (!forceRefresh) {
    const cached = getCached<Record<number, TeamRecentForm>>(
      PANDASCORE_FORM_CACHE_KEY
    );
    if (cached) return cached.value;
  }

  try {
    const pastMatches = await fetchEndpoint(
      `/valorant/matches/past?sort=-end_at&per_page=100`,
      token
    );

    const formMap: Record<number, TeamRecentForm> = {};

    for (const m of pastMatches) {
      const winnerId = m.winner_id;
      const oppA = m.opponents?.[0]?.opponent;
      const oppB = m.opponents?.[1]?.opponent;
      if (!winnerId || !oppA?.id || !oppB?.id) continue;

      for (const opp of [oppA, oppB]) {
        if (!opp.id || !opp.name) continue;
        if (!formMap[opp.id]) {
          formMap[opp.id] = {
            teamId: opp.id,
            name: opp.name,
            wins: 0,
            losses: 0,
          };
        }
        if (opp.id === winnerId) {
          formMap[opp.id].wins += 1;
        } else {
          formMap[opp.id].losses += 1;
        }
      }
    }

    setCached(PANDASCORE_FORM_CACHE_KEY, formMap, PANDASCORE_FORM_TTL_MS);
    return formMap;
  } catch {
    return {};
  }
}

/**
 * Fetches up to 300 recent completed Valorant matches (3 pages x 100, cached 30m)
 * for chronological Tier-weighted Elo, Margin-of-Victory, H2H, and per-map stats.
 */
export async function fetchPandaScorePastHistory(
  pages = 3,
  forceRefresh = false
): Promise<PandaScorePastMatch[]> {
  const token = process.env.PANDASCORE_API_KEY?.trim();
  if (!token) return [];

  if (!forceRefresh) {
    const cached = getCached<PandaScorePastMatch[]>(
      PANDASCORE_HISTORY_CACHE_KEY
    );
    if (cached) return cached.value;
  }

  try {
    const pageRequests = Array.from({ length: pages }, (_, idx) =>
      fetchEndpoint(
        `/valorant/matches/past?sort=-end_at&per_page=100&page=${idx + 1}`,
        token
      ).catch(() => [] as RawPandaScoreMatch[])
    );

    const pagesData = await Promise.all(pageRequests);
    const flat = pagesData.flat();
    const seen = new Set<number>();
    const history: PandaScorePastMatch[] = [];

    for (const m of flat) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);

      const winnerId = m.winner_id;
      const oppA = m.opponents?.[0]?.opponent;
      const oppB = m.opponents?.[1]?.opponent;
      if (!winnerId || !oppA?.id || !oppA.name || !oppB?.id || !oppB.name) {
        continue;
      }

      const resA = m.results?.find((r) => r.team_id === oppA.id)?.score ?? 0;
      const resB = m.results?.find((r) => r.team_id === oppB.id)?.score ?? 0;
      const leagueName = m.league?.name ?? "Valorant";
      const tournamentName = m.tournament?.name ?? m.serie?.full_name ?? "";

      const games = (m.games ?? []).map((g) => ({
        mapName: normalizeMapName(g.map?.name),
        winnerId: g.winner?.id ?? null,
      }));

      history.push({
        id: m.id,
        endedAt:
          m.end_at ?? m.scheduled_at ?? m.begin_at ?? new Date().toISOString(),
        tier: normalizeTier(m.tournament?.tier, leagueName),
        leagueName,
        tournamentName,
        isPlayoffs: detectPlayoffs(`${leagueName} ${tournamentName} ${m.name ?? ""}`),
        winnerId,
        teamAId: oppA.id,
        teamAName: oppA.name,
        teamBId: oppB.id,
        teamBName: oppB.name,
        scoreA: resA,
        scoreB: resB,
        games,
        rosterA: extractRoster(m.teams, oppA.id),
        rosterB: extractRoster(m.teams, oppB.id),
      });
    }

    setCached(
      PANDASCORE_HISTORY_CACHE_KEY,
      history,
      PANDASCORE_HISTORY_TTL_MS
    );
    return history;
  } catch {
    return [];
  }
}
