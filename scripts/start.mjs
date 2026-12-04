import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

if (process.env.CURSOR_APP_ID) {
  process.env.DATABASE_URL = "file:/tmp/herd2home.db";
} else if (!process.env.DATABASE_URL?.trim()) {
  process.env.DATABASE_URL = "file:./dev.db";
}

const ensure = spawnSync(process.execPath, [path.join(projectRoot, "scripts/ensure-pilot-seed.mjs")], {
  stdio: "inherit",
  env: process.env,
  cwd: projectRoot,
});
if (ensure.status !== 0) {
  console.error("[start] ensure-pilot-seed failed; refusing to start without a schema");
  process.exit(ensure.status ?? 1);
}

const nextBin = path.join(projectRoot, "node_modules", ".bin", "next");
const start = spawnSync(nextBin, ["start"], {
  stdio: "inherit",
  env: process.env,
  cwd: projectRoot,
});
process.exit(start.status ?? 1);
