import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const matches = await prisma.match.findMany({
      include: {
        teamA: {
          select: { id: true, name: true, tag: true, region: true },
        },
        teamB: {
          select: { id: true, name: true, tag: true, region: true },
        },
      },
      orderBy: { scheduledAt: "desc" },
    });

    return NextResponse.json(matches);
  } catch (error) {
    console.error("GET /api/matches failed:", error);
    return NextResponse.json(
      { error: "Failed to load matches" },
      { status: 500 }
    );
  }
}
