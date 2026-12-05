import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/** Paths that must never be served over HTTP (SQLite / private asset trees). */
function isBlockedAssetPath(pathname: string): boolean {
  const p = pathname.toLowerCase();
  if (p.includes("..")) return true;
  if (p.startsWith("/server-assets")) return true;
  if (p.startsWith("/data/")) return true;
  if (p.startsWith("/prisma/") && (p.endsWith(".db") || p.includes("dev.db"))) return true;
  if (p.endsWith(".sqlite") || p.endsWith(".sqlite-journal")) return true;
  if (p.endsWith(".db") || p.endsWith(".db-journal")) return true;
  if (p.endsWith(".bin")) return true;
  return false;
}

function hostOnly(value: string | null): string | null {
  if (!value) return null;
  try {
    if (value.includes("://")) return new URL(value).host;
  } catch {
    // fall through — treat as a bare host
  }
  return value.split(",")[0]?.trim().slice(0, 120) || null;
}

/**
 * Secret-free note when a Server Action POST arrives with Origin ≠ Host /
 * x-forwarded-host. Helps confirm CSRF aborts on hosted reverse proxies.
 */
function noteActionHostMismatch(request: NextRequest) {
  if (request.method !== "POST") return;
  if (!request.headers.has("next-action")) return;

  const originHost = hostOnly(request.headers.get("origin"));
  const forwardedHost = hostOnly(request.headers.get("x-forwarded-host"));
  const host = hostOnly(request.headers.get("host"));
  const compareHost = forwardedHost || host;
  if (!originHost || !compareHost || originHost === compareHost) return;

  console.error(
    "[proxy] server-action host mismatch",
    JSON.stringify({
      path: request.nextUrl.pathname,
      originHost,
      forwardedHost,
      host,
    }),
  );
}

export function proxy(request: NextRequest) {
  if (isBlockedAssetPath(request.nextUrl.pathname)) {
    return new NextResponse(null, { status: 404 });
  }

  noteActionHostMismatch(request);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);
  return NextResponse.next({
    request: { headers: requestHeaders },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest).*)"],
};
