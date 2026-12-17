import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const teams = await prisma.team.findMany({
      include: {
        mapStats: {
          orderBy: { mapName: "asc" },
        },
      },
      orderBy: { eloRating: "desc" },
    });

    return NextResponse.json(teams);
  } catch (error) {
    console.error("GET /api/teams failed:", error);
    return NextResponse.json(
      { error: "Failed to load teams" },
      { status: 500 }
    );
  }
}
