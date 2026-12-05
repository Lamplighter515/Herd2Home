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

export function proxy(request: NextRequest) {
  if (isBlockedAssetPath(request.nextUrl.pathname)) {
    return new NextResponse(null, { status: 404 });
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);
  return NextResponse.next({
    request: { headers: requestHeaders },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest).*)"],
};
