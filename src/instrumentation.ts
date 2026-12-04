/**
 * Hosted cold start: ensure /tmp SQLite exists and is seeded once.
 * Skipped on Edge and local `next dev` (use pnpm db:push / db:seed locally).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.CURSOR_APP_ID && process.env.NODE_ENV !== "production") return;

  if (!process.env.DATABASE_URL?.trim()) {
    process.env.DATABASE_URL = process.env.CURSOR_APP_ID
      ? "file:/tmp/herd2home.db"
      : "file:./dev.db";
  }

  const { spawnSync } = await import("node:child_process");
  const path = await import("node:path");
  const script = path.join(process.cwd(), "scripts/ensure-pilot-seed.mjs");
  const result = spawnSync(process.execPath, [script], {
    stdio: "inherit",
    env: process.env,
    cwd: process.cwd(),
  });
  if (result.status !== 0) {
    console.error("[instrumentation] ensure-pilot-seed failed", result.status, result.error);
  }
}
