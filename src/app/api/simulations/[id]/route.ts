import { NextResponse } from "next/server";
import { BetResult } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const VALID_RESULTS = new Set<BetResult>(["PENDING", "WIN", "LOSS"]);

interface PatchPayload {
  closingOdds?: number | null;
  result?: BetResult;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as PatchPayload;

    const updateData: { closingOdds?: number | null; result?: BetResult } = {};

    if ("closingOdds" in body) {
      if (body.closingOdds === null || body.closingOdds === undefined) {
        updateData.closingOdds = null;
      } else if (
        typeof body.closingOdds === "number" &&
        Number.isFinite(body.closingOdds) &&
        body.closingOdds > 1
      ) {
        updateData.closingOdds = body.closingOdds;
      } else {
        return NextResponse.json(
          { error: "closingOdds must be null or greater than 1.00" },
          { status: 400 }
        );
      }
    }

    if ("result" in body && body.result !== undefined) {
      if (!VALID_RESULTS.has(body.result)) {
        return NextResponse.json(
          { error: "result must be PENDING, WIN, or LOSS" },
          { status: 400 }
        );
      }
      updateData.result = body.result;
    }

    const updated = await prisma.betSimulation.update({
      where: { id },
      data: updateData,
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
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error("PATCH /api/simulations/[id] failed:", error);
    return NextResponse.json(
      { error: "Failed to update paper bet" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await prisma.betSimulation.delete({ where: { id } });
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error("DELETE /api/simulations/[id] failed:", error);
    return NextResponse.json(
      { error: "Failed to delete paper bet" },
      { status: 500 }
    );
  }
}
