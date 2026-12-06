import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/** Exact public host for this published app — never sibling Cursor apps. */
export const PUBLIC_APP_HOST = "herd-2-home.apps.grok.bot";

const LOCAL_DEV_HOSTS = new Set([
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

/** Browser Origin/Referer must be this app only (exact host or local dev). */
export function isAllowedAppHost(host: string | null): boolean {
  if (!host) return false;
  if (host === PUBLIC_APP_HOST) return true;
  if (LOCAL_DEV_HOSTS.has(host)) return true;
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

  if (host === PUBLIC_APP_HOST || (forwarded === PUBLIC_APP_HOST)) {
    return `https://${PUBLIC_APP_HOST}`;
  }

  if (LOCAL_DEV_HOSTS.has(host)) {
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

/**
 * 303 redirect that stays on the same browser origin.
 *
 * Critical for login/signup behind the apps proxy: Set-Cookie is bound to the
 * host the browser POSTed to. Absolute Location to a different host/scheme
 * (or a pinned public URL while the cookie landed on an internal Host) drops
 * the new session and looks like "login did nothing". Relative Location keeps
 * the browser on the same host the cookie was set for.
 */
export function redirectTo(_request: NextRequest, targetPath: string) {
  const path = targetPath.startsWith("/") ? targetPath : `/${targetPath}`;
  return new NextResponse(null, {
    status: 303,
    headers: { Location: path },
  });
}

/**
 * Whether Set-Cookie should use Secure. Prefer the browser-facing proto so
 * local HTTP previews with CURSOR_APP_ID still store cookies.
 */
export function cookieSecureForRequest(request: NextRequest): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    request.nextUrl.protocol.replace(":", "");
  if (proto === "https") return true;
  if (proto === "http") return false;
  return Boolean(process.env.CURSOR_APP_ID);
}

/**
 * Reject cross-site credential POSTs. Origin/Referer must match THIS app's
 * exact host (or local dev). Sibling *.apps.grok.bot apps are not trusted.
 * Missing both is allowed for locked-down clients; SameSite cookies still help.
 */
export function assertSameAppPost(request: NextRequest): { ok: true } | { ok: false; reason: string } {
  const originHost = hostOnly(request.headers.get("origin"));
  const refererHost = hostOnly(request.headers.get("referer"));

  if (originHost) {
    if (!isAllowedAppHost(originHost)) {
      return { ok: false, reason: "origin_not_allowed" };
    }
    return { ok: true };
  }

  if (refererHost) {
    if (!isAllowedAppHost(refererHost)) {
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
