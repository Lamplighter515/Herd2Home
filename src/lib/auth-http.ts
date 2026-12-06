import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PUBLIC_APP_HOST = "herd-2-home.apps.grok.bot";

const ALLOWED_APP_HOSTS = new Set([
  PUBLIC_APP_HOST,
  "localhost:3000",
  "localhost:3010",
  "localhost:3011",
  "localhost:3020",
  "127.0.0.1:3000",
  "127.0.0.1:3010",
  "127.0.0.1:3011",
  "127.0.0.1:3020",
]);

function hostOnly(value: string | null): string | null {
  if (!value) return null;
  try {
    if (value.includes("://")) return new URL(value).host.toLowerCase();
  } catch {
    // bare host
  }
  return value.split(",")[0]?.trim().toLowerCase() || null;
}

function isAllowedAppHost(host: string | null): boolean {
  if (!host) return false;
  if (ALLOWED_APP_HOSTS.has(host)) return true;
  // Cursor apps: <slug>.apps.grok.bot
  if (host.endsWith(".apps.grok.bot")) return true;
  return false;
}

/**
 * Redirect base from the request's own Host / x-forwarded-host only.
 * Never trust Origin/Referer (open-redirect risk).
 */
export function publicOrigin(request: NextRequest): string {
  const forwarded = hostOnly(request.headers.get("x-forwarded-host"));
  const hostHeader = hostOnly(request.headers.get("host"));
  let host = forwarded || hostHeader || "localhost:3000";

  // Behind some proxies Host is internal; pin to the known public app host.
  const hostLooksInternal =
    host.startsWith("127.") || host.includes("localhost") || !host.includes(".");
  if (process.env.CURSOR_APP_ID && hostLooksInternal) {
    return `https://${PUBLIC_APP_HOST}`;
  }

  const protoHeader = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto =
    protoHeader ||
    (hostLooksInternal ? "http" : "https");

  // Public apps host is always HTTPS on Cursor hosting.
  if (host === PUBLIC_APP_HOST || host.endsWith(".apps.grok.bot")) {
    return `https://${host}`;
  }

  return `${proto}://${host}`;
}

export function redirectTo(request: NextRequest, path: string) {
  return NextResponse.redirect(new URL(path, publicOrigin(request)), 303);
}

/**
 * Reject cross-site credential POSTs. Same-site forms send Origin/Referer
 * matching the app host; missing both is allowed (some privacy browsers).
 */
export function assertSameAppPost(request: NextRequest): { ok: true } | { ok: false; reason: string } {
  const appHost =
    hostOnly(request.headers.get("x-forwarded-host")) ||
    hostOnly(request.headers.get("host"));
  const originHost = hostOnly(request.headers.get("origin"));
  const refererHost = hostOnly(request.headers.get("referer"));

  if (originHost) {
    if (!isAllowedAppHost(originHost)) {
      return { ok: false, reason: "origin_not_allowed" };
    }
    if (appHost && originHost !== appHost && !isAllowedAppHost(appHost)) {
      // Proxy Host may differ; Origin is an allowed apps host — accept.
    }
    return { ok: true };
  }

  if (refererHost) {
    if (!isAllowedAppHost(refererHost)) {
      return { ok: false, reason: "referer_not_allowed" };
    }
    return { ok: true };
  }

  // No Origin/Referer — allow for locked-down clients; SameSite cookies still help.
  return { ok: true };
}

/** Read classic HTML form bodies reliably (urlencoded first, then multipart). */
export async function readFormFields(
  request: NextRequest,
): Promise<{ ok: true; fields: Record<string, string> } | { ok: false; reason: string }> {
  const contentType = request.headers.get("content-type") || "";

  try {
    if (contentType.includes("application/x-www-form-urlencoded") || contentType === "") {
      const text = await request.text();
      if (!text && contentType === "") {
        // Empty body with no content-type — try formData as last resort not available.
        return { ok: false, reason: "empty_body" };
      }
      const params = new URLSearchParams(text);
      const fields: Record<string, string> = {};
      for (const [key, value] of params.entries()) {
        fields[key] = value;
      }
      return { ok: true, fields };
    }

    const formData = await request.formData();
    const fields: Record<string, string> = {};
    for (const [key, value] of formData.entries()) {
      if (typeof value === "string") fields[key] = value;
    }
    return { ok: true, fields };
  } catch (err) {
    console.error(
      "[auth-http] readFormFields failed",
      err instanceof Error ? err.message : err,
    );
    return { ok: false, reason: "form_parse" };
  }
}
