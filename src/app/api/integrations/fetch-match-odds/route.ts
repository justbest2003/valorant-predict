import { NextResponse } from "next/server";
import {
  fetchOddsForMatchOnDemand,
  isOddsPapiConfigured,
} from "@/lib/providers/oddspapi";

interface FetchMatchOddsPayload {
  fixtureId?: string;
  teamAName: string;
  teamATag?: string;
  teamBName: string;
  teamBTag?: string;
  forceRefresh?: boolean;
}

export async function POST(request: Request) {
  if (!isOddsPapiConfigured()) {
    return NextResponse.json(
      { error: "ODDSPAPI_API_KEY is not configured in .env" },
      { status: 400 }
    );
  }

  try {
    const body = (await request.json()) as Partial<FetchMatchOddsPayload>;
    if (!body.teamAName || !body.teamBName) {
      return NextResponse.json(
        { error: "teamAName and teamBName are required" },
        { status: 400 }
      );
    }

    const result = await fetchOddsForMatchOnDemand({
      fixtureId: body.fixtureId,
      teamAName: body.teamAName,
      teamATag: body.teamATag,
      teamBName: body.teamBName,
      teamBTag: body.teamBTag,
      forceRefresh: Boolean(body.forceRefresh),
    });

    if (!result.odds) {
      return NextResponse.json({
        found: false,
        cached: result.cached,
        fetchedAt: result.fetchedAt,
        apiCallsUsed: result.apiCallsUsed,
        message:
          "No active OddsPapi fixture matched this pairing yet. Bookmakers may not have opened lines.",
      });
    }

    const swapped = result.swapped;
    const bookmakers = result.odds.bookmakers.map((b) =>
      swapped
        ? {
            bookmaker: b.bookmaker,
            oddsTeamA: b.oddsTeamB,
            oddsTeamB: b.oddsTeamA,
            updatedAt: b.updatedAt,
          }
        : b
    );

    const pinnacleLine = result.odds.pinnacleLine
      ? swapped
        ? {
            bookmaker: result.odds.pinnacleLine.bookmaker,
            oddsTeamA: result.odds.pinnacleLine.oddsTeamB,
            oddsTeamB: result.odds.pinnacleLine.oddsTeamA,
            updatedAt: result.odds.pinnacleLine.updatedAt,
          }
        : result.odds.pinnacleLine
      : null;

    return NextResponse.json({
      found: true,
      fixtureId: result.odds.fixtureId,
      cached: result.cached,
      fetchedAt: result.fetchedAt,
      apiCallsUsed: result.apiCallsUsed,
      bestOddsA: swapped ? result.odds.bestOddsB : result.odds.bestOddsA,
      bestOddsB: swapped ? result.odds.bestOddsA : result.odds.bestOddsB,
      pinnacleLine,
      bookmakers,
    });
  } catch (error) {
    console.error("POST /api/integrations/fetch-match-odds failed:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to fetch OddsPapi odds",
      },
      { status: 500 }
    );
  }
}
