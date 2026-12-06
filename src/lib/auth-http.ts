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
 * Redirect base from the request's own Host / x-forwarded-host only.
 * Never trust Origin/Referer (open-redirect risk). Pin hosted redirects to
 * this app's exact public host — never a sibling *.apps.grok.bot host.
 */
export function publicOrigin(request: NextRequest): string {
  const forwarded = hostOnly(request.headers.get("x-forwarded-host"));
  const hostHeader = hostOnly(request.headers.get("host"));
  let host = forwarded || hostHeader || "localhost:3000";

  const hostLooksInternal =
    host.startsWith("127.") || host.includes("localhost") || !host.includes(".");

  if (process.env.CURSOR_APP_ID) {
    // Always use the known public host on Cursor hosting.
    return `https://${PUBLIC_APP_HOST}`;
  }

  if (host === PUBLIC_APP_HOST) {
    return `https://${PUBLIC_APP_HOST}`;
  }

  // Reject accidental sibling-app hosts in the Host header.
  if (host.endsWith(".apps.grok.bot") && host !== PUBLIC_APP_HOST) {
    return `https://${PUBLIC_APP_HOST}`;
  }

  const protoHeader = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = protoHeader || (hostLooksInternal ? "http" : "https");
  return `${proto}://${host}`;
}

export function redirectTo(request: NextRequest, path: string) {
  return NextResponse.redirect(new URL(path, publicOrigin(request)), 303);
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
