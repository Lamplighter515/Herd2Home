/**
 * Resolve SQLite URL before PrismaClient is constructed.
 * On Cursor hosting / production always use /tmp — the publish pack has no
 * shipped *.db and the app filesystem is not reliably writable.
 *
 * Use a plain file path (no query string) so node:sqlite ensure and Prisma
 * always open the same file. Incomplete DBs are repaired at boot.
 */
export function isHostedOrProduction(): boolean {
  return Boolean(process.env.CURSOR_APP_ID) || process.env.NODE_ENV === "production";
}

function plainFileUrl(url: string): string {
  if (!url.startsWith("file:")) return url;
  return `file:${url.replace(/^file:/, "").split("?")[0]}`;
}

export function resolveDatabaseUrl(): string {
  if (isHostedOrProduction()) {
    return "file:/tmp/herd2home.db";
  }
  const existing = process.env.DATABASE_URL?.trim();
  if (existing) return plainFileUrl(existing);
  return "file:./dev.db";
}

process.env.DATABASE_URL = resolveDatabaseUrl();
