/**
 * Runtime helper: ensure SQLite schema exists and seed once when empty.
 * Hosted Cursor apps always use /tmp (writable); local uses prisma/dev.db.
 * Does not require `pnpm` on PATH — uses local node_modules binaries.
 *
 * Exit codes:
 * - 0: schema ready (seed applied, skipped, or best-effort failed)
 * - 1: could not create/sync schema (app cannot serve)
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function resolveDatabaseUrl() {
  if (process.env.CURSOR_APP_ID) return "file:/tmp/herd2home.db";
  if (process.env.DATABASE_URL?.trim()) return process.env.DATABASE_URL.trim();
  return "file:./dev.db";
}

process.env.DATABASE_URL = resolveDatabaseUrl();

function bin(name) {
  return path.join(projectRoot, "node_modules", ".bin", name);
}

function run(cmd, args, { fatal = true } = {}) {
  const result = spawnSync(cmd, args, {
    stdio: "inherit",
    env: process.env,
    cwd: projectRoot,
    shell: false,
  });
  if (result.error) {
    console.error("[ensure-pilot-seed] failed to spawn", cmd, result.error);
    if (fatal) process.exit(1);
    return false;
  }
  if (result.status !== 0) {
    if (fatal) process.exit(result.status ?? 1);
    return false;
  }
  return true;
}

console.log("[ensure-pilot-seed] DATABASE_URL=", process.env.DATABASE_URL);
run(bin("prisma"), ["db", "push", "--skip-generate"], { fatal: true });

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

try {
  const users = await prisma.user.count();
  if (users === 0) {
    console.log("[ensure-pilot-seed] empty database — running pilot seed once");
    const seeded = run(bin("tsx"), ["prisma/seed.ts"], { fatal: false });
    if (!seeded) {
      console.error(
        "[ensure-pilot-seed] seed failed — starting with empty schema. Check PILOT_PASSWORD (non-empty) and retry.",
      );
    }
  } else {
    console.log("[ensure-pilot-seed] database already seeded — skipping");
  }
} catch (err) {
  console.error("[ensure-pilot-seed] could not inspect database", err);
  process.exit(1);
} finally {
  await prisma.$disconnect();
}
