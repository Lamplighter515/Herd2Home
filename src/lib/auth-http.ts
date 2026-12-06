import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/** Exact public host for this published app — never sibling Cursor apps. */
export const PUBLIC_APP_HOST = "herd-2-home.apps.grok.bot";

function hostOnly(value: string | null): string | null {
  if (!value) return null;
  try {
    if (value.includes("://")) return new URL(value).host.toLowerCase();
  } catch {
    // bare host
  }
  return value.split(",")[0]?.trim().toLowerCase() || null;
}

function isLoopbackHost(host: string): boolean {
  const bare = host.split(":")[0] ?? host;
  return bare === "localhost" || bare === "127.0.0.1" || bare === "[::1]" || bare === "::1";
}

/** Browser Origin/Referer must be this app only (exact host or local loopback). */
export function isAllowedAppHost(host: string | null): boolean {
  if (!host) return false;
  if (host === PUBLIC_APP_HOST) return true;
  if (isLoopbackHost(host)) return true;
  return false;
}

/**
 * Public origin for absolute links. Prefer forwarded host/proto from the
 * reverse proxy; never trust Origin/Referer (open-redirect risk).
 */
export function publicOrigin(request: NextRequest): string {
  const forwarded = hostOnly(request.headers.get("x-forwarded-host"));
  const hostHeader = hostOnly(request.headers.get("host"));
  const host = forwarded || hostHeader || "localhost:3000";
  const protoHeader = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();

  if (host === PUBLIC_APP_HOST || forwarded === PUBLIC_APP_HOST) {
    return `https://${PUBLIC_APP_HOST}`;
  }

  if (isLoopbackHost(host)) {
    const proto = protoHeader === "https" ? "https" : "http";
    return `${proto}://${host}`;
  }

  // Sibling apps host — pin to this app on Cursor hosting.
  if (host.endsWith(".apps.grok.bot") && host !== PUBLIC_APP_HOST) {
    return `https://${PUBLIC_APP_HOST}`;
  }

  if (process.env.CURSOR_APP_ID) {
    // Unknown internal host behind Cursor proxy → public app URL.
    return `https://${PUBLIC_APP_HOST}`;
  }

  const hostLooksInternal =
    host.startsWith("127.") || host.includes("localhost") || !host.includes(".");
  const proto = protoHeader || (hostLooksInternal ? "http" : "https");
  return `${proto}://${host}`;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Browser origin for post-auth redirects. Prefer Origin/Referer (what the
 * browser actually used) over x-forwarded-host: Next may rewrite a relative
 * Location against the forwarded public host, sending the user to the live
 * private app gate instead of finishing login on the current host.
 */
function browserOrigin(request: NextRequest): string | null {
  const origin = request.headers.get("origin");
  if (origin && /^https?:\/\//i.test(origin)) {
    try {
      return new URL(origin).origin;
    } catch {
      // ignore
    }
  }
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * 303 redirect that stays on the same browser origin.
 *
 * Location is absolutized from the browser Origin/Referer when present so a
 * reverse proxy's x-forwarded-host cannot yank the navigation to a different
 * host (which drops the new session cookie and looks like "login did nothing").
 * HTML meta refresh is a fallback if Location is mishandled.
 */
export function redirectTo(request: NextRequest, targetPath: string) {
  const path = targetPath.startsWith("/") ? targetPath : `/${targetPath}`;
  const origin = browserOrigin(request);
  const location = origin ? new URL(path, origin).toString() : path;
  const safe = escapeHtmlAttr(location);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${safe}"><title>Redirecting…</title></head><body><p><a href="${safe}">Continue</a></p></body></html>`;
  return new NextResponse(html, {
    status: 303,
    headers: {
      Location: location,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Whether Set-Cookie should use Secure.
 * Prefer the browser's Origin/Referer scheme — a proxy that claims https while
 * the browser is on http will reject Secure cookies and login looks stuck.
 */
export function cookieSecureForRequest(request: NextRequest): boolean {
  // Force-on only. Never force-off via env — a baked COOKIE_SECURE=false would
  // weaken the live HTTPS app. Browser Origin/Referer decide HTTP vs HTTPS.
  if (process.env.COOKIE_SECURE === "true") return true;

  const origin = request.headers.get("origin") || "";
  if (origin.startsWith("http://")) return false;
  if (origin.startsWith("https://")) return true;

  const referer = request.headers.get("referer") || "";
  if (referer.startsWith("http://")) return false;
  if (referer.startsWith("https://")) return true;

  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    request.nextUrl.protocol.replace(":", "");
  if (proto === "https") return true;
  if (proto === "http") return false;
  return Boolean(process.env.CURSOR_APP_ID);
}

/**
 * Reject cross-site credential POSTs. Origin/Referer must match THIS app's
 * exact host, the forwarded public host, or local loopback. Sibling
 * *.apps.grok.bot apps are not trusted. Missing both is allowed for
 * locked-down clients; SameSite cookies still help.
 */
export function assertSameAppPost(request: NextRequest): { ok: true } | { ok: false; reason: string } {
  const originHost = hostOnly(request.headers.get("origin"));
  const refererHost = hostOnly(request.headers.get("referer"));
  const forwardedHost = hostOnly(request.headers.get("x-forwarded-host"));

  const allowed = (host: string | null) => {
    if (!host) return false;
    if (isAllowedAppHost(host)) return true;
    // Browser host matches what the apps proxy says it is.
    if (forwardedHost && host === forwardedHost) return true;
    return false;
  };

  if (originHost) {
    if (!allowed(originHost)) {
      return { ok: false, reason: "origin_not_allowed" };
    }
    return { ok: true };
  }

  if (refererHost) {
    if (!allowed(refererHost)) {
      return { ok: false, reason: "referer_not_allowed" };
    }
    return { ok: true };
  }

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
