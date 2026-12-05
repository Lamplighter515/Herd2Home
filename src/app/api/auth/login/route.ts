import { createHash } from "crypto";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { applySessionCookies, issueSession, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { takeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function clientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || request.headers.get("x-real-ip") || "unknown";
}

function clientKey(ip: string): string {
  return createHash("sha256").update(ip || "unknown").digest("hex").slice(0, 32);
}

function publicOrigin(request: NextRequest): string {
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      return new URL(origin).origin;
    } catch {
      // fall through
    }
  }
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      // fall through
    }
  }
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host") ||
    "localhost:3000";
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (host.includes("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

function redirectTo(request: NextRequest, path: string) {
  return NextResponse.redirect(new URL(path, publicOrigin(request)), 303);
}

/** Classic form POST login — same proxy-safe path as signup. */
export async function POST(request: NextRequest) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return redirectTo(request, "/login?error=1");
  }

  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");
  const ip = clientIp(request);

  const ipLimit = takeRateLimit(`login:ip:${clientKey(ip)}`, {
    limit: 20,
    windowMs: 15 * 60 * 1000,
  });
  if (!ipLimit.ok) return redirectTo(request, "/login?error=rate");

  if (email) {
    const emailLimit = takeRateLimit(`login:email:${email}`, {
      limit: 8,
      windowMs: 15 * 60 * 1000,
    });
    if (!emailLimit.ok) return redirectTo(request, "/login?error=rate");
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email },
      include: { memberships: { orderBy: { farm: { name: "asc" } } } },
    });

    if (!user || !verifyPassword(password, user.passwordHash)) {
      return redirectTo(request, "/login?error=1");
    }

    const farmId = user.memberships[0]?.farmId ?? null;
    const session = await issueSession(user.id, farmId);
    const response = redirectTo(request, "/dashboard");
    applySessionCookies(response.cookies, session);
    return response;
  } catch (err) {
    console.error("[api/auth/login] failed", err instanceof Error ? err.message : err);
    return redirectTo(request, "/login?error=1");
  }
}
