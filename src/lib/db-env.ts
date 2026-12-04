/** Set SQLite URL before PrismaClient is constructed. */
if (!process.env.DATABASE_URL?.trim()) {
  process.env.DATABASE_URL = process.env.CURSOR_APP_ID
    ? "file:/tmp/herd2home.db"
    : "file:./dev.db";
}
