import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Lightweight readiness probe for hosted boot diagnosis. */
export async function GET() {
  try {
    const users = await prisma.user.count();
    return NextResponse.json({
      ok: true,
      databaseUrl:
        process.env.CURSOR_APP_ID || process.env.NODE_ENV === "production"
          ? "file:/tmp/herd2home.db"
          : "local",
      users,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "db error";
    return NextResponse.json({ ok: false, error: message }, { status: 503 });
  }
}
