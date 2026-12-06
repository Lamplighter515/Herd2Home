import type { NextRequest } from "next/server";
import { applySessionCookies, issueSession } from "@/lib/auth";
import {
  assertSameAppPost,
  cookieSecureForRequest,
  readFormFields,
  redirectTo,
} from "@/lib/auth-http";
import { recordRequestError } from "@/lib/boot-diag";
import { registerFarmAccount } from "@/lib/register-farm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function clientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || request.headers.get("x-real-ip") || "unknown";
}

function fail(request: NextRequest, error: string, reason: string) {
  console.error("[api/auth/signup]", reason);
  recordRequestError({
    message: `[signup] ${reason}`,
    path: "/api/auth/signup",
    method: "POST",
    routePath: "/api/auth/signup",
    routeType: "action",
  });
  const params = new URLSearchParams({ error, reason });
  return redirectTo(request, `/signup?${params.toString()}`);
}

/**
 * Classic form POST signup — avoids Next.js Server Action CSRF Origin checks
 * that break behind the Cursor apps reverse proxy.
 */
export async function POST(request: NextRequest) {
  const sameApp = assertSameAppPost(request);
  if (!sameApp.ok) {
    return fail(request, "server", sameApp.reason);
  }

  const parsed = await readFormFields(request);
  if (!parsed.ok) {
    return fail(request, "server", parsed.reason);
  }
  const fields = parsed.fields;

  const result = await registerFarmAccount({
    name: String(fields.name ?? ""),
    email: String(fields.email ?? ""),
    password: String(fields.password ?? ""),
    farmName: String(fields.farmName ?? ""),
    city: String(fields.city ?? ""),
    county: String(fields.county ?? ""),
    state: String(fields.state ?? "IN"),
    inviteCode: String(fields.inviteCode ?? ""),
    clientIp: clientIp(request),
  });

  if (!result.ok) {
    const params = new URLSearchParams({ error: result.error });
    if (result.code) params.set("code", result.code);
    if (result.reason) params.set("reason", result.reason);
    console.error("[api/auth/signup] register failed", result.error, result.code, result.reason);
    return redirectTo(request, `/signup?${params.toString()}`);
  }

  try {
    const session = await issueSession(result.userId, result.farmId, {
      secure: cookieSecureForRequest(request),
    });
    const response = redirectTo(request, "/dashboard");
    applySessionCookies(response.cookies, session);
    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[api/auth/signup] session failed", message.slice(0, 300));
    recordRequestError({
      message: `[signup] session ${message}`,
      path: "/api/auth/signup",
      method: "POST",
      routePath: "/api/auth/signup",
      routeType: "action",
    });
    return redirectTo(request, "/signup?error=session&reason=session_cookie");
  }
}
