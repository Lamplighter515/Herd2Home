import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Node-only cold-start seed. Imported only from instrumentation when
 * NEXT_RUNTIME === "nodejs" so Edge analysis never sees these APIs.
 *
 * Never throw — a failed ensure must not take down Next.js register()
 * or every request. Public pages degrade when the DB is not ready yet.
 */
export function ensureHostedPilotSeed() {
  if (process.env.CURSOR_APP_ID || process.env.NODE_ENV === "production") {
    process.env.DATABASE_URL = "file:/tmp/herd2home.db";
  } else if (!process.env.DATABASE_URL?.trim()) {
    process.env.DATABASE_URL = "file:./dev.db";
  }

  const script = path.join(process.cwd(), "scripts/ensure-pilot-seed.mjs");
  // Prefer the same Node binary that is running Next (PATH may not include `node`).
  const result = spawnSync(process.execPath, [script], {
    stdio: "inherit",
    env: {
      ...process.env,
      // node:sqlite is experimental on some 22.x builds; keep the flag harmless elsewhere.
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --experimental-sqlite`.trim(),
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
