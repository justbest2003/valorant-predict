import { getAllCachedByPrefix, getCached, setCached } from "@/lib/cache";

const ODDSPAPI_BASE_URL = "https://api.oddspapi.io/v4";
const FIXTURES_CACHE_KEY = "oddspapi:valorant:fixtures";
const ODDS_CACHE_PREFIX = "oddspapi:odds:";

const FIXTURES_TTL_MS = 45 * 60 * 1000; // 45 minutes — saves quota!
const MATCH_ODDS_TTL_MS = 10 * 60 * 1000; // 10 minutes per fixture

export interface BookmakerLine {
  bookmaker: string;
  oddsTeamA: number;
  oddsTeamB: number;
  updatedAt: string | null;
}

export interface OddsPapiFixtureSummary {
  fixtureId: string;
  sportId: number;
  tournamentName: string;
  teamAName: string;
  teamBName: string;
  startTime: string;
  status: "UPCOMING" | "LIVE" | "COMPLETED";
}

export interface OddsPapiMatchOddsDTO extends OddsPapiFixtureSummary {
  bestOddsA: { price: number; bookmaker: string } | null;
  bestOddsB: { price: number; bookmaker: string } | null;
  pinnacleLine: BookmakerLine | null;
  bookmakers: BookmakerLine[];
}

interface RawFixture {
  fixtureId?: string;
  id?: string;
  sportId?: number;
  tournamentName?: string;
  tournament?: { name?: string };
  participant1Name?: string;
  participant2Name?: string;
  homeName?: string;
  awayName?: string;
  startTime?: string;
  statusId?: number;
  hasOdds?: boolean;
}

interface RawPlayerPrice {
  active?: boolean;
  price?: number;
  changedAt?: string;
  bookmakerChangedAt?: string;
}

interface RawOutcome {
  players?: Record<string, RawPlayerPrice>;
}

interface RawMarket {
  marketActive?: boolean;
  outcomes?: Record<string, RawOutcome>;
}

interface RawBookmakerEntry {
  bookmakerIsActive?: boolean;
  suspended?: boolean;
  markets?: Record<string, RawMarket>;
}

interface RawOddsResponse {
  fixtureId?: string;
  participant1Name?: string;
  participant2Name?: string;
  bookmakerOdds?: Record<string, RawBookmakerEntry>;
}

export function isOddsPapiConfigured(): boolean {
  return Boolean(process.env.ODDSPAPI_API_KEY?.trim());
}

/**
 * Use ODDSPAPI_VALORANT_SPORT_ID from .env or default directly to 61 (Valorant)
 * to avoid spending an extra API credit on /v4/sports.
 */
export function getValorantSportId(): number {
  const envOverride = Number(process.env.ODDSPAPI_VALORANT_SPORT_ID);
  if (Number.isFinite(envOverride) && envOverride > 0) {
    return envOverride;
  }
  return 61;
}

function normalizeTeamName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function namesMatch(a: string, b: string): boolean {
  const na = normalizeTeamName(a);
  const nb = normalizeTeamName(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

async function fetchOddsPapiJson<T>(
  path: string,
  params: Record<string, string | number | boolean | undefined>
): Promise<T> {
  const apiKey = process.env.ODDSPAPI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("ODDSPAPI_API_KEY is not configured in .env");
  }

  const url = new URL(`${ODDSPAPI_BASE_URL}${path}`);
  url.searchParams.set("apiKey", apiKey);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") {
      url.searchParams.set(k, String(v));
    }
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `OddsPapi HTTP ${res.status}: ${text.slice(0, 160) || res.statusText}`
    );
  }

  return (await res.json()) as T;
}

function extractTwoWayMoneyline(
  entry: RawBookmakerEntry
): { oddsA: number; oddsB: number; updatedAt: string | null } | null {
  if (!entry.markets || entry.suspended) return null;

  const preferredMarketIds = ["101", "1", "1001", "201", "11"];
  const allMarketKeys = Object.keys(entry.markets);
  const orderedKeys = [
    ...preferredMarketIds.filter((id) => id in entry.markets!),
    ...allMarketKeys.filter((id) => !preferredMarketIds.includes(id)),
  ];

  for (const key of orderedKeys) {
    const market = entry.markets[key];
    if (!market?.outcomes) continue;

    const outcomeEntries = Object.entries(market.outcomes);
    if (outcomeEntries.length !== 2) continue;

    const prices: Array<{ price: number; updatedAt: string | null }> = [];
    for (const [, outcome] of outcomeEntries) {
      const playerNode =
        outcome.players?.["0"] ?? Object.values(outcome.players ?? {})[0];
      const price = playerNode?.price;
      if (typeof price === "number" && Number.isFinite(price) && price > 1.01) {
        prices.push({
          price,
          updatedAt:
            playerNode?.bookmakerChangedAt ?? playerNode?.changedAt ?? null,
        });
      }
    }

    if (prices.length === 2) {
      return {
        oddsA: prices[0].price,
        oddsB: prices[1].price,
        updatedAt: prices[0].updatedAt ?? prices[1].updatedAt,
      };
    }
  }

  return null;
}

/**
 * Returns cached OddsPapi fixtures without making any network request.
 */
export function getCachedOddsPapiFixtures(): {
  fixtures: OddsPapiFixtureSummary[];
  fetchedAt: string | null;
} {
  const cached = getCached<OddsPapiFixtureSummary[]>(FIXTURES_CACHE_KEY);
  if (!cached) return { fixtures: [], fetchedAt: null };
  return {
    fixtures: cached.value,
    fetchedAt: new Date(cached.fetchedAt).toISOString(),
  };
}

/**
 * Returns all currently cached individual match odds (0 API calls).
 */
export function getAllCachedOddsPapiOdds(): OddsPapiMatchOddsDTO[] {
  return getAllCachedByPrefix<OddsPapiMatchOddsDTO>(ODDS_CACHE_PREFIX).map(
    (entry) => entry.value
  );
}

/**
 * Fetches Valorant fixtures list from OddsPapi (1 API credit, cached 45 min).
 */
export async function fetchOddsPapiFixtures(forceRefresh = false): Promise<{
  fixtures: OddsPapiFixtureSummary[];
  cached: boolean;
  fetchedAt: string;
  apiCallsUsed: number;
}> {
  if (!forceRefresh) {
    const existing = getCached<OddsPapiFixtureSummary[]>(FIXTURES_CACHE_KEY);
    if (existing) {
      return {
        fixtures: existing.value,
        cached: true,
        fetchedAt: new Date(existing.fetchedAt).toISOString(),
        apiCallsUsed: 0,
      };
    }
  }

  const sportId = getValorantSportId();
  const fromIso = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  const toIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const fixturesRaw = await fetchOddsPapiJson<
    RawFixture[] | { fixtures?: RawFixture[] }
  >("/fixtures", {
    sportId,
    hasOdds: true,
    from: fromIso,
    to: toIso,
  });

  const rawList: RawFixture[] = Array.isArray(fixturesRaw)
    ? fixturesRaw
    : Array.isArray(fixturesRaw?.fixtures)
      ? fixturesRaw.fixtures
      : [];

  const normalized: OddsPapiFixtureSummary[] = rawList
    .filter(
      (f) =>
        (f.fixtureId ?? f.id) &&
        (f.statusId === 0 || f.statusId === 1 || f.statusId === undefined)
    )
    .map((f) => ({
      fixtureId: (f.fixtureId ?? f.id)!,
      sportId,
      tournamentName: f.tournamentName ?? f.tournament?.name ?? "Valorant",
      teamAName: f.participant1Name ?? f.homeName ?? "Team A",
      teamBName: f.participant2Name ?? f.awayName ?? "Team B",
      startTime: f.startTime ?? new Date().toISOString(),
      status: f.statusId === 1 ? "LIVE" : "UPCOMING",
    }));

  const saved = setCached(FIXTURES_CACHE_KEY, normalized, FIXTURES_TTL_MS);

  return {
    fixtures: saved.value,
    cached: false,
    fetchedAt: new Date(saved.fetchedAt).toISOString(),
    apiCallsUsed: 1,
  };
}

/**
 * On-demand single-match odds fetcher (1 credit per fixture, cached 10 min).
 * Can resolve fixtureId either directly or by matching teamAName / teamBName
 * against the 45-min cached fixtures list.
 */
export async function fetchOddsForMatchOnDemand(params: {
  fixtureId?: string;
  teamAName: string;
  teamATag?: string;
  teamBName: string;
  teamBTag?: string;
  forceRefresh?: boolean;
}): Promise<{
  odds: OddsPapiMatchOddsDTO | null;
  swapped: boolean;
  cached: boolean;
  fetchedAt: string;
  apiCallsUsed: number;
}> {
  let apiCallsUsed = 0;
  let targetFixture: OddsPapiFixtureSummary | undefined;
  let swapped = false;

  if (params.fixtureId) {
    const { fixtures } = getCachedOddsPapiFixtures();
    targetFixture = fixtures.find((f) => f.fixtureId === params.fixtureId) ?? {
      fixtureId: params.fixtureId,
      sportId: getValorantSportId(),
      tournamentName: "Valorant",
      teamAName: params.teamAName,
      teamBName: params.teamBName,
      startTime: new Date().toISOString(),
      status: "UPCOMING",
    };
  } else {
    const fixturesResult = await fetchOddsPapiFixtures(false);
    apiCallsUsed += fixturesResult.apiCallsUsed;

    for (const f of fixturesResult.fixtures) {
      const direct =
        (namesMatch(params.teamAName, f.teamAName) ||
          (params.teamATag ? namesMatch(params.teamATag, f.teamAName) : false)) &&
        (namesMatch(params.teamBName, f.teamBName) ||
          (params.teamBTag ? namesMatch(params.teamBTag, f.teamBName) : false));

      if (direct) {
        targetFixture = f;
        swapped = false;
        break;
      }

      const rev =
        (namesMatch(params.teamAName, f.teamBName) ||
          (params.teamATag ? namesMatch(params.teamATag, f.teamBName) : false)) &&
        (namesMatch(params.teamBName, f.teamAName) ||
          (params.teamBTag ? namesMatch(params.teamBTag, f.teamAName) : false));

      if (rev) {
        targetFixture = f;
        swapped = true;
        break;
      }
    }
  }

  if (!targetFixture) {
    return {
      odds: null,
      swapped: false,
      cached: apiCallsUsed === 0,
      fetchedAt: new Date().toISOString(),
      apiCallsUsed,
    };
  }

  const oddsCacheKey = `${ODDS_CACHE_PREFIX}${targetFixture.fixtureId}`;
  if (!params.forceRefresh) {
    const cachedOdds = getCached<OddsPapiMatchOddsDTO>(oddsCacheKey);
    if (cachedOdds) {
      return {
        odds: cachedOdds.value,
        swapped,
        cached: true,
        fetchedAt: new Date(cachedOdds.fetchedAt).toISOString(),
        apiCallsUsed,
      };
    }
  }

  const oddsData = await fetchOddsPapiJson<RawOddsResponse>("/odds", {
    fixtureId: targetFixture.fixtureId,
    oddsFormat: "decimal",
    language: "en",
  });
  apiCallsUsed += 1;

  const EXCLUDED_BOOKS = ["polymarket", "kalshi"];
  const PRIORITY_BOOKS = [
    "ggbet",
    "gg.bet",
    "pinnacle",
    "bet365",
    "thunderpick",
    "1xbet",
    "betway",
    "unibet",
    "parimatch",
  ];

  const bookmakers: BookmakerLine[] = [];
  for (const [slug, bookEntry] of Object.entries(
    oddsData.bookmakerOdds ?? {}
  )) {
    if (bookEntry.bookmakerIsActive === false) continue;
    const lowerSlug = slug.toLowerCase();
    if (EXCLUDED_BOOKS.some((ex) => lowerSlug.includes(ex))) continue;

    const line = extractTwoWayMoneyline(bookEntry);
    if (line) {
      bookmakers.push({
        bookmaker: slug,
        oddsTeamA: line.oddsA,
        oddsTeamB: line.oddsB,
        updatedAt: line.updatedAt,
      });
    }
  }

  // Sort so preferred esports bookmakers (GG.bet, Pinnacle, Bet365, etc.) appear first
  bookmakers.sort((a, b) => {
    const idxA = PRIORITY_BOOKS.findIndex((p) =>
      a.bookmaker.toLowerCase().includes(p)
    );
    const idxB = PRIORITY_BOOKS.findIndex((p) =>
      b.bookmaker.toLowerCase().includes(p)
    );
    const rankA = idxA === -1 ? 999 : idxA;
    const rankB = idxB === -1 ? 999 : idxB;
    return rankA - rankB;
  });

  let bestOddsA: { price: number; bookmaker: string } | null = null;
  let bestOddsB: { price: number; bookmaker: string } | null = null;
  for (const b of bookmakers) {
    if (!bestOddsA || b.oddsTeamA > bestOddsA.price) {
      bestOddsA = { price: b.oddsTeamA, bookmaker: b.bookmaker };
    }
    if (!bestOddsB || b.oddsTeamB > bestOddsB.price) {
      bestOddsB = { price: b.oddsTeamB, bookmaker: b.bookmaker };
    }
  }

  const pinnacleLine =
    bookmakers.find((b) => b.bookmaker.toLowerCase().includes("pinnacle")) ??
    null;

  const dto: OddsPapiMatchOddsDTO = {
    ...targetFixture,
    bestOddsA,
    bestOddsB,
    pinnacleLine,
    bookmakers,
  };

  const saved = setCached(oddsCacheKey, dto, MATCH_ODDS_TTL_MS);

  return {
    odds: saved.value,
    swapped,
    cached: false,
    fetchedAt: new Date(saved.fetchedAt).toISOString(),
    apiCallsUsed,
  };
}
