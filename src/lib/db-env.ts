/**
 * Resolve SQLite URL before PrismaClient is constructed.
 * On Cursor hosting / production always use /tmp — the publish pack has no
 * shipped *.db and the app filesystem is not reliably writable.
 */
export function isHostedOrProduction(): boolean {
  return Boolean(process.env.CURSOR_APP_ID) || process.env.NODE_ENV === "production";
}

export function resolveDatabaseUrl(): string {
  if (isHostedOrProduction()) {
    return "file:/tmp/herd2home.db";
  }
  const existing = process.env.DATABASE_URL?.trim();
  if (existing) return existing;
  return "file:./dev.db";
}

process.env.DATABASE_URL = resolveDatabaseUrl();
