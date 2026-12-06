/**
 * Resolve DATABASE_URL for Prisma.
 *
 * Hosted Cursor apps: platform injects Postgres DATABASE_URL when
 * cursor-app.json declares `{ "database": "postgres" }`. Never override it
 * to SQLite /tmp — that storage is ephemeral per instance.
 *
 * Local: set DATABASE_URL to a Postgres URL (see .env.example).
 * Never log or print the connection string.
 */

export function isHostedOrProduction(): boolean {
  return Boolean(process.env.CURSOR_APP_ID) || process.env.NODE_ENV === "production";
}

export function databaseUrlKind(url = process.env.DATABASE_URL?.trim() ?? ""): string {
  if (!url) return "unset";
  if (url.startsWith("file:")) {
    return url.includes("/tmp/") ? "file:/tmp/..." : "file:other";
  }
  if (/^postgres(ql)?:\/\//i.test(url)) return "postgres";
  return "other";
}

/**
 * Returns the Postgres URL, or undefined if missing/invalid for this environment.
 * Does not invent a SQLite fallback.
 */
export function resolveDatabaseUrl(): string | undefined {
  const existing = process.env.DATABASE_URL?.trim();
  if (!existing) return undefined;
  if (existing.startsWith("file:")) {
    // Hosted must not use ephemeral SQLite; local leftover file: URLs are rejected too
    // now that the Prisma provider is postgresql.
    console.error("[db-env] DATABASE_URL must be a Postgres URL (file: SQLite is no longer supported)");
    return undefined;
  }
  return existing;
}

const resolved = resolveDatabaseUrl();
if (resolved) {
  process.env.DATABASE_URL = resolved;
}
