/**
 * Local convenience entry for `pnpm db:seed`.
 * Delegates to scripts/seed-pilot-runtime.mjs (no bundled SQLite, no buyer PII).
 */
import { spawnSync } from "node:child_process";
import path from "node:path";

const script = path.join(process.cwd(), "scripts", "seed-pilot-runtime.mjs");
const result = spawnSync(process.execPath, [script], {
  stdio: "inherit",
  env: process.env,
  cwd: process.cwd(),
});
process.exit(result.status ?? 1);
