import { NextResponse } from "next/server";
import {
  fetchOddsPapiFixtures,
  getAllCachedOddsPapiOdds,
  getCachedOddsPapiFixtures,
  isOddsPapiConfigured,
  type OddsPapiFixtureSummary,
  type OddsPapiMatchOddsDTO,
} from "@/lib/providers/oddspapi";
import {
  fetchPandaScoreValorantMatchesWithMeta,
  isPandaScoreConfigured,
  type PandaScoreMatchDTO,
} from "@/lib/providers/pandascore";
import type {
  LiveFeedResponseDTO,
  ProviderStatusDTO,
  UnifiedLiveMatchDTO,
} from "@/types/analytics";

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function namesMatch(a: string, b: string): boolean {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function deriveShortTag(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return words
      .map((w) => w[0])
      .join("")
      .toUpperCase()
      .slice(0, 5);
  }
  return name.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 4) || "TBD";
}

function findMatchingOdds(
  ps: PandaScoreMatchDTO,
  oddsList: OddsPapiMatchOddsDTO[],
  usedFixtureIds: Set<string>
): { odds: OddsPapiMatchOddsDTO; swapped: boolean } | null {
  for (const o of oddsList) {
    if (usedFixtureIds.has(o.fixtureId)) continue;

    const directMatch =
      (namesMatch(ps.teamA.name, o.teamAName) ||
        namesMatch(ps.teamA.tag, o.teamAName)) &&
      (namesMatch(ps.teamB.name, o.teamBName) ||
        namesMatch(ps.teamB.tag, o.teamBName));

    if (directMatch) {
      usedFixtureIds.add(o.fixtureId);
      return { odds: o, swapped: false };
    }

    const swappedMatch =
      (namesMatch(ps.teamA.name, o.teamBName) ||
        namesMatch(ps.teamA.tag, o.teamBName)) &&
      (namesMatch(ps.teamB.name, o.teamAName) ||
        namesMatch(ps.teamB.tag, o.teamAName));

    if (swappedMatch) {
      usedFixtureIds.add(o.fixtureId);
      return { odds: o, swapped: true };
    }
  }

  return null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const includeOddsFixtures =
    url.searchParams.get("includeOddsFixtures") === "1";

  const psConfigured = isPandaScoreConfigured();
  const oddsConfigured = isOddsPapiConfigured();

  let psMatches: PandaScoreMatchDTO[] = [];
  let oddsFixtures: OddsPapiFixtureSummary[] = [];

  const psStatus: ProviderStatusDTO = {
    configured: psConfigured,
    ok: false,
    count: 0,
    cached: false,
    fetchedAt: null,
  };

  const oddsStatus: ProviderStatusDTO = {
    configured: oddsConfigured,
    ok: oddsConfigured,
    count: 0,
    cached: true,
    fetchedAt: null,
  };

  // 1. Fetch PandaScore (3-minute TTL cache by default)
  if (psConfigured) {
    try {
      const res = await fetchPandaScoreValorantMatchesWithMeta(
        15,
        forceRefresh
      );
      psMatches = res.matches;
      psStatus.ok = true;
      psStatus.count = res.matches.length;
      psStatus.cached = res.cached;
      psStatus.fetchedAt = res.fetchedAt;
    } catch (err: unknown) {
      psStatus.error =
        err instanceof Error ? err.message : "PandaScore request failed";
    }
  }

  // 2. OddsPapi: ZERO automatic API calls on page load!
  //    Only read from cache unless `includeOddsFixtures=1` is explicitly requested.
  if (oddsConfigured) {
    if (includeOddsFixtures) {
      try {
        const res = await fetchOddsPapiFixtures(forceRefresh);
        oddsFixtures = res.fixtures;
        oddsStatus.ok = true;
        oddsStatus.count = res.fixtures.length;
        oddsStatus.cached = res.cached;
        oddsStatus.fetchedAt = res.fetchedAt;
      } catch (err: unknown) {
        oddsStatus.ok = false;
        oddsStatus.error =
          err instanceof Error ? err.message : "OddsPapi fixtures failed";
      }
    } else {
      const cachedFixtures = getCachedOddsPapiFixtures();
      oddsFixtures = cachedFixtures.fixtures;
      oddsStatus.ok = true;
      oddsStatus.count = cachedFixtures.fixtures.length;
      oddsStatus.cached = true;
      oddsStatus.fetchedAt = cachedFixtures.fetchedAt;
    }
  }

  // Pull any previously fetched per-match odds from cache (0 API credits)
  const cachedOddsList = getAllCachedOddsPapiOdds();
  const usedFixtureIds = new Set<string>();
  const unified: UnifiedLiveMatchDTO[] = [];

  for (const ps of psMatches) {
    const matched = findMatchingOdds(ps, cachedOddsList, usedFixtureIds);
    const odds = matched?.odds;
    const swapped = matched?.swapped ?? false;

    const bookmakers = odds
      ? odds.bookmakers.map((b) =>
          swapped
            ? {
                bookmaker: b.bookmaker,
                oddsTeamA: b.oddsTeamB,
                oddsTeamB: b.oddsTeamA,
                updatedAt: b.updatedAt,
              }
            : b
        )
      : [];

    const pinnacleLine = odds?.pinnacleLine
      ? swapped
        ? {
            bookmaker: odds.pinnacleLine.bookmaker,
            oddsTeamA: odds.pinnacleLine.oddsTeamB,
            oddsTeamB: odds.pinnacleLine.oddsTeamA,
            updatedAt: odds.pinnacleLine.updatedAt,
          }
        : odds.pinnacleLine
      : null;

    unified.push({
      id: `ps-${ps.externalId}`,
      oddsFixtureId: odds?.fixtureId,
      source: odds ? "PANDASCORE+ODDSPAPI" : "PANDASCORE",
      tournament: ps.tournament,
      format: ps.format,
      status: ps.status,
      scheduledAt: ps.scheduledAt,
      teamAName: ps.teamA.name,
      teamATag: ps.teamA.tag,
      teamBName: ps.teamB.name,
      teamBTag: ps.teamB.tag,
      pickedMaps: ps.pickedMaps,
      streamUrl: ps.streamUrl,
      bestOddsA: odds ? (swapped ? odds.bestOddsB : odds.bestOddsA) : null,
      bestOddsB: odds ? (swapped ? odds.bestOddsA : odds.bestOddsB) : null,
      pinnacleLine,
      bookmakers,
      oddsCached: Boolean(odds),
    });
  }

  // If user explicitly loaded OddsPapi fixtures and PandaScore didn't include some, show them too
  for (const f of oddsFixtures) {
    const alreadyInUnified = unified.some(
      (u) =>
        u.oddsFixtureId === f.fixtureId ||
        ((namesMatch(u.teamAName, f.teamAName) &&
          namesMatch(u.teamBName, f.teamBName)) ||
          (namesMatch(u.teamAName, f.teamBName) &&
            namesMatch(u.teamBName, f.teamAName)))
    );
    if (alreadyInUnified) continue;

    const cachedOdds = cachedOddsList.find((c) => c.fixtureId === f.fixtureId);
    unified.push({
      id: `op-${f.fixtureId}`,
      oddsFixtureId: f.fixtureId,
      source: "ODDSPAPI",
      tournament: f.tournamentName,
      format: "BO3",
      status: f.status,
      scheduledAt: f.startTime,
      teamAName: f.teamAName,
      teamATag: deriveShortTag(f.teamAName),
      teamBName: f.teamBName,
      teamBTag: deriveShortTag(f.teamBName),
      pickedMaps: [],
      streamUrl: null,
      bestOddsA: cachedOdds?.bestOddsA ?? null,
      bestOddsB: cachedOdds?.bestOddsB ?? null,
      pinnacleLine: cachedOdds?.pinnacleLine ?? null,
      bookmakers: cachedOdds?.bookmakers ?? [],
      oddsCached: Boolean(cachedOdds),
    });
  }

  const response: LiveFeedResponseDTO = {
    fetchedAt: new Date().toISOString(),
    providers: {
      pandascore: psStatus,
      oddspapi: oddsStatus,
    },
    matches: unified,
  };

  return NextResponse.json(response);
}
