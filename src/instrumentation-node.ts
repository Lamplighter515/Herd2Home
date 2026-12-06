import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Node-only cold-start seed. Imported only from instrumentation when
 * NEXT_RUNTIME === "nodejs" so Edge analysis never sees these APIs.
 *
 * Never throw — a failed ensure must not take down Next.js register()
 * or every request. Public pages degrade when the DB is not ready yet.
 *
 * Uses platform DATABASE_URL (Postgres). Does not rewrite to /tmp SQLite.
 */
export function ensureHostedPilotSeed() {
  if (!process.env.DATABASE_URL?.trim()) {
    console.error(
      "[instrumentation] DATABASE_URL unset — skipping ensure (public pages will degrade)",
    );
    return;
  }
  if (process.env.DATABASE_URL.trim().startsWith("file:")) {
    console.error(
      "[instrumentation] refusing file: DATABASE_URL — Postgres required; skipping ensure",
    );
    return;
  }

  const script = path.join(process.cwd(), "scripts/ensure-pilot-seed.mjs");
  // Prefer the same Node binary that is running Next (PATH may not include `node`).
  const result = spawnSync(process.execPath, [script], {
    stdio: "inherit",
    env: {
      ...process.env,
      // Instrumentation may race with start.mjs / sibling workers — skip if locked.
      H2H_ENSURE_IF_LOCKED: "skip",
    },
    cwd: process.cwd(),
  });
  if (result.status !== 0) {
    console.error(
      "[instrumentation] ensure-pilot-seed failed (continuing without blocking serve)",
      result.status,
      result.error,
    );
    // Request paths still call ensureDbSchema() lazily — do not throw here.
    return;
  }
  console.log("[instrumentation] ensure-pilot-seed ok");
}
