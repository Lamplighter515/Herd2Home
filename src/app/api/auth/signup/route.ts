import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { applySessionCookies, issueSession } from "@/lib/auth";
import { registerFarmAccount } from "@/lib/register-farm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function clientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || request.headers.get("x-real-ip") || "unknown";
}

/** Prefer the browser-visible origin so redirects stay on the public app host. */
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

/**
 * Classic form POST signup — avoids Next.js Server Action CSRF Origin checks
 * that break behind the Cursor apps reverse proxy.
 */
export async function POST(request: NextRequest) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (err) {
    console.error("[api/auth/signup] formData failed", err instanceof Error ? err.message : err);
    return redirectTo(request, "/signup?error=server");
  }

  const result = await registerFarmAccount({
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    farmName: String(formData.get("farmName") ?? ""),
    city: String(formData.get("city") ?? ""),
    county: String(formData.get("county") ?? ""),
    state: String(formData.get("state") ?? "IN"),
    clientIp: clientIp(request),
  });

  if (!result.ok) {
    const params = new URLSearchParams({ error: result.error });
    if (result.code) params.set("code", result.code);
    return redirectTo(request, `/signup?${params.toString()}`);
  }

  try {
    const session = await issueSession(result.userId, result.farmId);
    const response = redirectTo(request, "/dashboard");
    applySessionCookies(response.cookies, session);
    return response;
  } catch (err) {
    console.error("[api/auth/signup] session failed", err instanceof Error ? err.message : err);
    return redirectTo(request, "/signup?error=session");
  }
}
