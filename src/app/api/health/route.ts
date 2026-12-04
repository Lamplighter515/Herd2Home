import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Lightweight readiness probe.
 * Optional hardening: when HEALTHCHECK_TOKEN is set, require x-health-token header.
 */
export async function GET(request: NextRequest) {
  const expected = process.env.HEALTHCHECK_TOKEN?.trim();
  if (expected && request.headers.get("x-health-token") !== expected) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
