/**
 * Simulates live after a failed boot ensure: empty /tmp, NO boot seed script,
 * only lazy ensureDbSchema + Prisma signup writes.
 */
import { existsSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbFile = "/tmp/herd2home.db";
const tsxCli = path.join(projectRoot, "node_modules", "tsx", "dist", "cli.mjs");
const helper = path.join(projectRoot, "scripts", "_lazy-schema-signup-helper.ts");

function wipe() {
  for (const p of [
    dbFile,
    `${dbFile}-wal`,
    `${dbFile}-shm`,
    `${dbFile}-journal`,
    "/tmp/herd2home-db-ready.json",
    "/tmp/herd2home-db.lock",
  ]) {
    try {
      if (existsSync(p)) unlinkSync(p);
    } catch {
      // ignore
    }
  }
}

wipe();

const result = spawnSync(
  process.execPath,
  ["--experimental-sqlite", tsxCli, helper],
  {
    cwd: projectRoot,
    env: {
      ...process.env,
      CURSOR_APP_ID: "lazy-test",
      NODE_ENV: "production",
      DATABASE_URL: "file:/tmp/herd2home.db",
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --experimental-sqlite`.trim(),
    },
    stdio: "inherit",
  },
);

process.exit(result.status ?? 1);
