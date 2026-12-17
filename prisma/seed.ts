import {
  BetResult,
  MatchFormat,
  MatchStatus,
  PrismaClient,
  Region,
} from "@prisma/client";

const prisma = new PrismaClient();

type SeedMapStat = {
  mapName: string;
  matchesPlayed: number;
  winRate: number;
  attackWinRate: number;
  defenseWinRate: number;
  pistolWinRate: number;
};

type SeedTeam = {
  name: string;
  tag: string;
  region: Region;
  eloRating: number;
  confidenceScore: number;
  mapStats: SeedMapStat[];
};

const TEAMS: SeedTeam[] = [
  {
    name: "Sentinels",
    tag: "SEN",
    region: Region.AMERICAS,
    eloRating: 1645,
    confidenceScore: 0.88,
    mapStats: [
      { mapName: "Ascent", matchesPlayed: 14, winRate: 0.57, attackWinRate: 0.50, defenseWinRate: 0.58, pistolWinRate: 0.54 },
      { mapName: "Bind", matchesPlayed: 12, winRate: 0.58, attackWinRate: 0.53, defenseWinRate: 0.56, pistolWinRate: 0.52 },
      { mapName: "Haven", matchesPlayed: 11, winRate: 0.64, attackWinRate: 0.55, defenseWinRate: 0.57, pistolWinRate: 0.59 },
      { mapName: "Lotus", matchesPlayed: 16, winRate: 0.69, attackWinRate: 0.59, defenseWinRate: 0.54, pistolWinRate: 0.56 },
      { mapName: "Sunset", matchesPlayed: 15, winRate: 0.73, attackWinRate: 0.60, defenseWinRate: 0.56, pistolWinRate: 0.60 },
      { mapName: "Abyss", matchesPlayed: 9, winRate: 0.56, attackWinRate: 0.52, defenseWinRate: 0.51, pistolWinRate: 0.50 },
      { mapName: "Pearl", matchesPlayed: 10, winRate: 0.60, attackWinRate: 0.54, defenseWinRate: 0.53, pistolWinRate: 0.55 },
    ],
  },
  {
    name: "G2 Esports",
    tag: "G2",
    region: Region.AMERICAS,
    eloRating: 1685,
    confidenceScore: 0.91,
    mapStats: [
      { mapName: "Ascent", matchesPlayed: 18, winRate: 0.72, attackWinRate: 0.54, defenseWinRate: 0.64, pistolWinRate: 0.58 },
      { mapName: "Bind", matchesPlayed: 15, winRate: 0.67, attackWinRate: 0.55, defenseWinRate: 0.60, pistolWinRate: 0.57 },
      { mapName: "Haven", matchesPlayed: 14, winRate: 0.64, attackWinRate: 0.56, defenseWinRate: 0.58, pistolWinRate: 0.54 },
      { mapName: "Lotus", matchesPlayed: 16, winRate: 0.63, attackWinRate: 0.57, defenseWinRate: 0.55, pistolWinRate: 0.53 },
      { mapName: "Sunset", matchesPlayed: 10, winRate: 0.50, attackWinRate: 0.49, defenseWinRate: 0.51, pistolWinRate: 0.48 },
      { mapName: "Abyss", matchesPlayed: 12, winRate: 0.67, attackWinRate: 0.56, defenseWinRate: 0.57, pistolWinRate: 0.56 },
      { mapName: "Pearl", matchesPlayed: 13, winRate: 0.69, attackWinRate: 0.58, defenseWinRate: 0.56, pistolWinRate: 0.59 },
    ],
  },
  {
    name: "Fnatic",
    tag: "FNC",
    region: Region.EMEA,
    eloRating: 1660,
    confidenceScore: 0.89,
    mapStats: [
      { mapName: "Ascent", matchesPlayed: 15, winRate: 0.67, attackWinRate: 0.53, defenseWinRate: 0.61, pistolWinRate: 0.55 },
      { mapName: "Bind", matchesPlayed: 14, winRate: 0.64, attackWinRate: 0.54, defenseWinRate: 0.58, pistolWinRate: 0.54 },
      { mapName: "Haven", matchesPlayed: 17, winRate: 0.71, attackWinRate: 0.58, defenseWinRate: 0.60, pistolWinRate: 0.61 },
      { mapName: "Lotus", matchesPlayed: 19, winRate: 0.74, attackWinRate: 0.61, defenseWinRate: 0.57, pistolWinRate: 0.58 },
      { mapName: "Sunset", matchesPlayed: 8, winRate: 0.38, attackWinRate: 0.45, defenseWinRate: 0.47, pistolWinRate: 0.44 },
      { mapName: "Abyss", matchesPlayed: 10, winRate: 0.60, attackWinRate: 0.53, defenseWinRate: 0.55, pistolWinRate: 0.52 },
      { mapName: "Pearl", matchesPlayed: 11, winRate: 0.55, attackWinRate: 0.51, defenseWinRate: 0.52, pistolWinRate: 0.50 },
    ],
  },
  {
    name: "Team Heretics",
    tag: "TH",
    region: Region.EMEA,
    eloRating: 1675,
    confidenceScore: 0.90,
    mapStats: [
      { mapName: "Ascent", matchesPlayed: 13, winRate: 0.54, attackWinRate: 0.51, defenseWinRate: 0.53, pistolWinRate: 0.54 },
      { mapName: "Bind", matchesPlayed: 14, winRate: 0.64, attackWinRate: 0.56, defenseWinRate: 0.55, pistolWinRate: 0.57 },
      { mapName: "Haven", matchesPlayed: 12, winRate: 0.58, attackWinRate: 0.54, defenseWinRate: 0.53, pistolWinRate: 0.55 },
      { mapName: "Lotus", matchesPlayed: 15, winRate: 0.67, attackWinRate: 0.58, defenseWinRate: 0.55, pistolWinRate: 0.58 },
      { mapName: "Sunset", matchesPlayed: 18, winRate: 0.78, attackWinRate: 0.62, defenseWinRate: 0.59, pistolWinRate: 0.63 },
      { mapName: "Abyss", matchesPlayed: 14, winRate: 0.71, attackWinRate: 0.59, defenseWinRate: 0.56, pistolWinRate: 0.59 },
      { mapName: "Pearl", matchesPlayed: 11, winRate: 0.64, attackWinRate: 0.55, defenseWinRate: 0.54, pistolWinRate: 0.56 },
    ],
  },
  {
    name: "Paper Rex",
    tag: "PRX",
    region: Region.PACIFIC,
    eloRating: 1630,
    confidenceScore: 0.86,
    mapStats: [
      { mapName: "Ascent", matchesPlayed: 10, winRate: 0.40, attackWinRate: 0.48, defenseWinRate: 0.46, pistolWinRate: 0.50 },
      { mapName: "Bind", matchesPlayed: 17, winRate: 0.71, attackWinRate: 0.60, defenseWinRate: 0.56, pistolWinRate: 0.59 },
      { mapName: "Haven", matchesPlayed: 12, winRate: 0.58, attackWinRate: 0.56, defenseWinRate: 0.51, pistolWinRate: 0.54 },
      { mapName: "Lotus", matchesPlayed: 15, winRate: 0.67, attackWinRate: 0.61, defenseWinRate: 0.52, pistolWinRate: 0.57 },
      { mapName: "Sunset", matchesPlayed: 16, winRate: 0.75, attackWinRate: 0.63, defenseWinRate: 0.55, pistolWinRate: 0.61 },
      { mapName: "Abyss", matchesPlayed: 9, winRate: 0.56, attackWinRate: 0.54, defenseWinRate: 0.49, pistolWinRate: 0.53 },
      { mapName: "Pearl", matchesPlayed: 14, winRate: 0.71, attackWinRate: 0.59, defenseWinRate: 0.55, pistolWinRate: 0.58 },
    ],
  },
  {
    name: "Gen.G",
    tag: "GEN",
    region: Region.PACIFIC,
    eloRating: 1690,
    confidenceScore: 0.92,
    mapStats: [
      { mapName: "Ascent", matchesPlayed: 19, winRate: 0.79, attackWinRate: 0.57, defenseWinRate: 0.66, pistolWinRate: 0.63 },
      { mapName: "Bind", matchesPlayed: 14, winRate: 0.64, attackWinRate: 0.55, defenseWinRate: 0.57, pistolWinRate: 0.56 },
      { mapName: "Haven", matchesPlayed: 15, winRate: 0.67, attackWinRate: 0.56, defenseWinRate: 0.59, pistolWinRate: 0.58 },
      { mapName: "Lotus", matchesPlayed: 18, winRate: 0.72, attackWinRate: 0.60, defenseWinRate: 0.56, pistolWinRate: 0.60 },
      { mapName: "Sunset", matchesPlayed: 13, winRate: 0.54, attackWinRate: 0.52, defenseWinRate: 0.51, pistolWinRate: 0.54 },
      { mapName: "Abyss", matchesPlayed: 11, winRate: 0.64, attackWinRate: 0.55, defenseWinRate: 0.55, pistolWinRate: 0.55 },
      { mapName: "Pearl", matchesPlayed: 12, winRate: 0.58, attackWinRate: 0.53, defenseWinRate: 0.54, pistolWinRate: 0.52 },
    ],
  },
  {
    name: "DRX",
    tag: "DRX",
    region: Region.PACIFIC,
    eloRating: 1615,
    confidenceScore: 0.85,
    mapStats: [
      { mapName: "Ascent", matchesPlayed: 15, winRate: 0.67, attackWinRate: 0.52, defenseWinRate: 0.60, pistolWinRate: 0.55 },
      { mapName: "Bind", matchesPlayed: 13, winRate: 0.62, attackWinRate: 0.54, defenseWinRate: 0.55, pistolWinRate: 0.53 },
      { mapName: "Haven", matchesPlayed: 16, winRate: 0.69, attackWinRate: 0.57, defenseWinRate: 0.58, pistolWinRate: 0.56 },
      { mapName: "Lotus", matchesPlayed: 12, winRate: 0.50, attackWinRate: 0.51, defenseWinRate: 0.49, pistolWinRate: 0.49 },
      { mapName: "Sunset", matchesPlayed: 11, winRate: 0.55, attackWinRate: 0.52, defenseWinRate: 0.53, pistolWinRate: 0.51 },
      { mapName: "Abyss", matchesPlayed: 13, winRate: 0.69, attackWinRate: 0.58, defenseWinRate: 0.56, pistolWinRate: 0.57 },
      { mapName: "Pearl", matchesPlayed: 9, winRate: 0.44, attackWinRate: 0.48, defenseWinRate: 0.49, pistolWinRate: 0.47 },
    ],
  },
  {
    name: "EDward Gaming",
    tag: "EDG",
    region: Region.CN,
    eloRating: 1680,
    confidenceScore: 0.90,
    mapStats: [
      { mapName: "Ascent", matchesPlayed: 13, winRate: 0.54, attackWinRate: 0.51, defenseWinRate: 0.54, pistolWinRate: 0.52 },
      { mapName: "Bind", matchesPlayed: 16, winRate: 0.69, attackWinRate: 0.58, defenseWinRate: 0.57, pistolWinRate: 0.59 },
      { mapName: "Haven", matchesPlayed: 15, winRate: 0.67, attackWinRate: 0.57, defenseWinRate: 0.56, pistolWinRate: 0.58 },
      { mapName: "Lotus", matchesPlayed: 17, winRate: 0.71, attackWinRate: 0.60, defenseWinRate: 0.55, pistolWinRate: 0.60 },
      { mapName: "Sunset", matchesPlayed: 17, winRate: 0.76, attackWinRate: 0.61, defenseWinRate: 0.58, pistolWinRate: 0.62 },
      { mapName: "Abyss", matchesPlayed: 12, winRate: 0.67, attackWinRate: 0.57, defenseWinRate: 0.55, pistolWinRate: 0.56 },
      { mapName: "Pearl", matchesPlayed: 10, winRate: 0.60, attackWinRate: 0.55, defenseWinRate: 0.53, pistolWinRate: 0.54 },
    ],
  },
];

async function main() {
  console.log("Seeding VCT Tier 1 teams and map statistics...");

  const teamByTag = new Map<string, string>();

  for (const teamData of TEAMS) {
    const team = await prisma.team.upsert({
      where: { tag: teamData.tag },
      update: {
        name: teamData.name,
        region: teamData.region,
        eloRating: teamData.eloRating,
        confidenceScore: teamData.confidenceScore,
      },
      create: {
        name: teamData.name,
        tag: teamData.tag,
        region: teamData.region,
        eloRating: teamData.eloRating,
        confidenceScore: teamData.confidenceScore,
      },
    });

    teamByTag.set(team.tag, team.id);

    for (const stat of teamData.mapStats) {
      await prisma.mapStat.upsert({
        where: {
          teamId_mapName: {
            teamId: team.id,
            mapName: stat.mapName,
          },
        },
        update: {
          matchesPlayed: stat.matchesPlayed,
          winRate: stat.winRate,
          attackWinRate: stat.attackWinRate,
          defenseWinRate: stat.defenseWinRate,
          pistolWinRate: stat.pistolWinRate,
        },
        create: {
          teamId: team.id,
          mapName: stat.mapName,
          matchesPlayed: stat.matchesPlayed,
          winRate: stat.winRate,
          attackWinRate: stat.attackWinRate,
          defenseWinRate: stat.defenseWinRate,
          pistolWinRate: stat.pistolWinRate,
        },
      });
    }
  }

  console.log(`Upserted ${TEAMS.length} teams and ${TEAMS.length * 7} map stat records.`);

  // Seed sample VCT matches and paper-trading simulations if none exist yet
  const existingMatches = await prisma.match.count();
  if (existingMatches === 0) {
    const now = Date.now();
    const hour = 60 * 60 * 1000;

    const match1 = await prisma.match.create({
      data: {
        teamAId: teamByTag.get("GEN")!,
        teamBId: teamByTag.get("TH")!,
        format: MatchFormat.BO3,
        tournament: "VCT Masters — Upper Finals",
        scheduledAt: new Date(now + 4 * hour),
        status: MatchStatus.UPCOMING,
      },
    });

    const match2 = await prisma.match.create({
      data: {
        teamAId: teamByTag.get("EDG")!,
        teamBId: teamByTag.get("G2")!,
        format: MatchFormat.BO5,
        tournament: "VCT Champions — Grand Final",
        scheduledAt: new Date(now + 24 * hour),
        status: MatchStatus.UPCOMING,
      },
    });

    const match3 = await prisma.match.create({
      data: {
        teamAId: teamByTag.get("SEN")!,
        teamBId: teamByTag.get("FNC")!,
        format: MatchFormat.BO3,
        tournament: "VCT Masters — Playoffs",
        scheduledAt: new Date(now - 24 * hour),
        status: MatchStatus.COMPLETED,
      },
    });

    const match4 = await prisma.match.create({
      data: {
        teamAId: teamByTag.get("PRX")!,
        teamBId: teamByTag.get("DRX")!,
        format: MatchFormat.BO3,
        tournament: "VCT Pacific — Playoffs",
        scheduledAt: new Date(now - 48 * hour),
        status: MatchStatus.COMPLETED,
      },
    });

    await prisma.betSimulation.createMany({
      data: [
        {
          matchId: match3.id,
          selectedTeamId: teamByTag.get("FNC")!,
          modelProb: 0.56,
          bookmakerOdds: 1.95,
          closingOdds: 1.82,
          evPercent: 9.2,
          suggestedStake: 24.21,
          bankrollAtTime: 1000,
          result: BetResult.WIN,
        },
        {
          matchId: match4.id,
          selectedTeamId: teamByTag.get("PRX")!,
          modelProb: 0.54,
          bookmakerOdds: 2.05,
          closingOdds: 1.96,
          evPercent: 10.7,
          suggestedStake: 25.48,
          bankrollAtTime: 1022.99,
          result: BetResult.LOSS,
        },
        {
          matchId: match1.id,
          selectedTeamId: teamByTag.get("GEN")!,
          modelProb: 0.55,
          bookmakerOdds: 1.98,
          closingOdds: null,
          evPercent: 8.9,
          suggestedStake: 22.64,
          bankrollAtTime: 997.51,
          result: BetResult.PENDING,
        },
      ],
    });

    console.log("Seeded 4 sample VCT matches and 3 initial paper-trade simulations.");
  } else {
    console.log(`Skipped match/simulation seed (${existingMatches} matches already exist).`);
  }
}

main()
  .catch((error) => {
    console.error("Error seeding database:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
