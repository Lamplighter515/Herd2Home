/**
 * Resolve SQLite URL before PrismaClient is constructed.
 * On Cursor hosting always use /tmp — the publish pack has no shipped *.db
 * and the app filesystem is not reliably writable.
 */
export function resolveDatabaseUrl(): string {
  if (process.env.CURSOR_APP_ID) {
    return "file:/tmp/herd2home.db";
  }
  const existing = process.env.DATABASE_URL?.trim();
  if (existing) return existing;
  return "file:./dev.db";
}

process.env.DATABASE_URL = resolveDatabaseUrl();
