import type { PaperTradingSummary, SeriesFormat } from "@/lib/math-engine";

export interface TeamMapStatDTO {
  id: string;
  teamId: string;
  mapName: string;
  matchesPlayed: number;
  winRate: number;
  attackWinRate: number;
  defenseWinRate: number;
  pistolWinRate: number;
}

export interface TeamDTO {
  id: string;
  name: string;
  tag: string;
  region: "AMERICAS" | "EMEA" | "PACIFIC" | "CN";
  eloRating: number;
  confidenceScore: number;
  updatedAt: string;
  mapStats: TeamMapStatDTO[];
}

export interface MatchDTO {
  id: string;
  teamAId: string;
  teamBId: string;
  format: SeriesFormat;
  tournament: string;
  scheduledAt: string;
  status: "UPCOMING" | "LIVE" | "COMPLETED" | "CANCELLED";
  teamA: {
    id: string;
    name: string;
    tag: string;
    region: string;
  };
  teamB: {
    id: string;
    name: string;
    tag: string;
    region: string;
  };
}

export interface BetSimulationDTO {
  id: string;
  matchId: string;
  selectedTeamId: string;
  modelProb: number;
  bookmakerOdds: number;
  closingOdds: number | null;
  evPercent: number;
  suggestedStake: number;
  bankrollAtTime: number;
  result: "PENDING" | "WIN" | "LOSS";
  createdAt: string;
  selectedTeam: {
    id: string;
    name: string;
    tag: string;
  };
  match: {
    id: string;
    format: SeriesFormat;
    tournament: string;
    scheduledAt: string;
    teamA: { id: string; name: string; tag: string };
    teamB: { id: string; name: string; tag: string };
  };
}

export interface SimulationsResponseDTO {
  simulations: BetSimulationDTO[];
  summary: PaperTradingSummary;
}

export interface ProviderStatusDTO {
  configured: boolean;
  ok: boolean;
  count: number;
  cached?: boolean;
  fetchedAt?: string | null;
  error?: string;
}

export interface LiveBookmakerLineDTO {
  bookmaker: string;
  oddsTeamA: number;
  oddsTeamB: number;
  updatedAt: string | null;
}

export interface UnifiedLiveMatchDTO {
  id: string;
  oddsFixtureId?: string;
  source: "PANDASCORE+ODDSPAPI" | "PANDASCORE" | "ODDSPAPI";
  tournament: string;
  format: SeriesFormat;
  status: "UPCOMING" | "LIVE" | "COMPLETED" | "CANCELLED";
  scheduledAt: string;
  teamAName: string;
  teamATag: string;
  teamBName: string;
  teamBTag: string;
  pickedMaps: string[];
  streamUrl: string | null;
  bestOddsA: { price: number; bookmaker: string } | null;
  bestOddsB: { price: number; bookmaker: string } | null;
  pinnacleLine: LiveBookmakerLineDTO | null;
  bookmakers: LiveBookmakerLineDTO[];
  oddsCached?: boolean;
}

export interface LiveFeedResponseDTO {
  fetchedAt: string;
  providers: {
    pandascore: ProviderStatusDTO;
    oddspapi: ProviderStatusDTO;
  };
  matches: UnifiedLiveMatchDTO[];
}
