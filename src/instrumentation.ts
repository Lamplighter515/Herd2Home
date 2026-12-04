/**
 * Hosted cold start: ensure /tmp SQLite exists and is seeded once.
 * Skipped on Edge and local `next dev` (use pnpm db:push / db:seed locally).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Always ensure DB on Node production / Cursor hosting; skip noisy local `next dev`.
  if (!process.env.CURSOR_APP_ID && process.env.NODE_ENV !== "production") return;

  const { ensureHostedPilotSeed } = await import("./instrumentation-node");
  ensureHostedPilotSeed();
}
