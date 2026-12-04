import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Node-only cold-start seed. Imported only from instrumentation when
 * NEXT_RUNTIME === "nodejs" so Edge analysis never sees these APIs.
 */
export function ensureHostedPilotSeed() {
  if (!process.env.DATABASE_URL?.trim()) {
    process.env.DATABASE_URL = process.env.CURSOR_APP_ID
      ? "file:/tmp/herd2home.db"
      : "file:./dev.db";
  }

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
