import { createHash } from "crypto";
import type { NextRequest } from "next/server";
import { applySessionCookies, issueSession, verifyPassword } from "@/lib/auth";
import {
  assertSameAppPost,
  cookieSecureForRequest,
  readFormFields,
  redirectTo,
} from "@/lib/auth-http";
import { recordRequestError } from "@/lib/boot-diag";
import { ensureDbSchema } from "@/lib/ensure-schema";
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

/** Classic form POST login — same proxy-safe path as signup. */
export async function POST(request: NextRequest) {
  const sameApp = assertSameAppPost(request);
  if (!sameApp.ok) {
    recordRequestError({
      message: `[login] ${sameApp.reason}`,
      path: "/api/auth/login",
      method: "POST",
    });
    return redirectTo(request, "/login?error=origin");
  }

  const parsed = await readFormFields(request);
  if (!parsed.ok) {
    recordRequestError({
      message: `[login] ${parsed.reason}`,
      path: "/api/auth/login",
      method: "POST",
    });
    return redirectTo(request, "/login?error=1");
  }

  const email = String(parsed.fields.email ?? "")
    .trim()
    .toLowerCase();
  const password = String(parsed.fields.password ?? "");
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
    const schema = await ensureDbSchema();
    if (!schema.ok) {
      recordRequestError({
        message: `[login] ${schema.reason}`,
        path: "/api/auth/login",
        method: "POST",
      });
      return redirectTo(request, `/login?error=schema`);
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: { memberships: { orderBy: { farm: { name: "asc" } } } },
    });

    if (!user) {
      // Fresh /tmp instances wipe accounts — make that obvious instead of a silent bounce.
      return redirectTo(request, "/login?error=missing");
    }

    if (!verifyPassword(password, user.passwordHash)) {
      return redirectTo(request, "/login?error=1");
    }

    const farmId = user.memberships[0]?.farmId ?? null;
    const session = await issueSession(user.id, farmId, {
      secure: cookieSecureForRequest(request),
    });
    const response = redirectTo(request, "/dashboard");
    applySessionCookies(response.cookies, session);
    return response;
  } catch (err) {
    console.error("[api/auth/login] failed", err instanceof Error ? err.message : err);
    recordRequestError({
      message: `[login] ${err instanceof Error ? err.message : String(err)}`,
      path: "/api/auth/login",
      method: "POST",
    });
    return redirectTo(request, "/login?error=1");
  }
}
