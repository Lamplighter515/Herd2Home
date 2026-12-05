import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Node-only cold-start seed. Imported only from instrumentation when
 * NEXT_RUNTIME === "nodejs" so Edge analysis never sees these APIs.
 */
export function ensureHostedPilotSeed() {
  if (process.env.CURSOR_APP_ID || process.env.NODE_ENV === "production") {
    process.env.DATABASE_URL = "file:/tmp/herd2home.db?connection_limit=1";
  } else if (!process.env.DATABASE_URL?.trim()) {
    process.env.DATABASE_URL = "file:./dev.db?connection_limit=1";
  }

  const script = path.join(process.cwd(), "scripts/ensure-pilot-seed.mjs");
  // Prefer the same Node binary that is running Next (PATH may not include `node`).
  const result = spawnSync(process.execPath, [script], {
    stdio: "inherit",
    env: {
      ...process.env,
      // node:sqlite is experimental on some 22.x builds; keep the flag harmless elsewhere.
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --experimental-sqlite`.trim(),
    },
    cwd: process.cwd(),
  });
  if (result.status !== 0) {
    console.error("[instrumentation] ensure-pilot-seed failed", result.status, result.error);
  } else {
    console.log("[instrumentation] ensure-pilot-seed ok");
  }
}
