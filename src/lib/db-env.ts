/**
 * Resolve SQLite URL before PrismaClient is constructed.
 * On Cursor hosting / production always use /tmp — the publish pack has no
 * shipped *.db and the app filesystem is not reliably writable.
 */
export function isHostedOrProduction(): boolean {
  return Boolean(process.env.CURSOR_APP_ID) || process.env.NODE_ENV === "production";
}

/** Keep a single writer connection — avoids flaky SQLite "database is locked" on signup. */
function withSqliteLimits(url: string): string {
  if (!url.startsWith("file:")) return url;
  if (url.includes("connection_limit=")) return url;
  return url.includes("?") ? `${url}&connection_limit=1` : `${url}?connection_limit=1`;
}

export function resolveDatabaseUrl(): string {
  if (isHostedOrProduction()) {
    return withSqliteLimits("file:/tmp/herd2home.db");
  }
  const existing = process.env.DATABASE_URL?.trim();
  if (existing) return withSqliteLimits(existing);
  return withSqliteLimits("file:./dev.db");
}

process.env.DATABASE_URL = resolveDatabaseUrl();
