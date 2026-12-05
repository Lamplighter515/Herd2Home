import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  collectLiveChecks,
  envFlags,
  readBootStatus,
  readRecentRequestErrors,
} from "@/lib/boot-diag";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Operator-only diagnosis. Fail closed unless BOOT_DIAG_TOKEN is set and
 * presented via x-boot-diag-token (never via query string).
 */
function authorized(request: NextRequest): boolean {
  const expected = process.env.BOOT_DIAG_TOKEN?.trim();
  if (!expected) return false;
  const header = request.headers.get("x-boot-diag-token")?.trim();
  return Boolean(header) && header === expected;
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    // Do not advertise the endpoint when locked or misconfigured.
    return new NextResponse(null, { status: 404 });
  }

  const bootStatus = readBootStatus();
  const live = await collectLiveChecks();
  const recentErrors = readRecentRequestErrors(20);

  return NextResponse.json(
    {
      ok: true,
      temporary: true,
      purpose: "hosted boot/render diagnosis — remove after the live error is identified",
      listenExpectation: {
        host: "0.0.0.0",
        portEnv: process.env.PORT?.trim() || "3000 (default when unset)",
        startCommand: "node scripts/start.mjs → next start --hostname 0.0.0.0 --port $PORT",
      },
      env: envFlags(),
      bootStatus,
      live,
      recentErrors,
      note:
        "ERROR digests like 3277059560 are Next.js production render digests. Match them in recentErrors[].digest.",
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
