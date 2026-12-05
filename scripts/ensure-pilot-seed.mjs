/**
 * Runtime helper: ensure SQLite schema + minimal pilot sample data.
 *
 * Hosted / production:
 *   - Always use file:/tmp/herd2home.db
 *   - prisma db push for schema (no shipped *.db / seed binaries)
 *   - scripts/seed-pilot-runtime.mjs for fake farm/herd rows only
 *   - Operator user only if PILOT_PASSWORD is set (hashed at runtime)
 *   - Never crash after schema is in place (PR #14 boot resilience)
 *
 * Local:
 *   - Same schema push; seed when empty via runtime JS (or legacy tsx seed if preferred)
 *
 * Exit 0 when the DB file/schema is usable; exit 1 only when schema cannot be created.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hostedDbPath = "/tmp/herd2home.db";
const runtimeSeed = path.join(projectRoot, "scripts", "seed-pilot-runtime.mjs");
// Capture before Prisma CLI/client can load a local .env into process.env.
const pilotPasswordAtBoot = process.env.PILOT_PASSWORD?.trim() || "";

function isHostedOrProduction() {
  return Boolean(process.env.CURSOR_APP_ID) || process.env.NODE_ENV === "production";
}

function resolveDatabaseUrl() {
  if (isHostedOrProduction()) return `file:${hostedDbPath}`;
  if (process.env.DATABASE_URL?.trim()) return process.env.DATABASE_URL.trim();
  return "file:./dev.db";
}

process.env.DATABASE_URL = resolveDatabaseUrl();

function bin(name) {
  return path.join(projectRoot, "node_modules", ".bin", name);
}

function run(cmd, args, { fatal = true, env = process.env } = {}) {
  const result = spawnSync(cmd, args, {
    stdio: "inherit",
    env,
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

// Schema from prisma/schema.prisma — never ship a pre-populated SQLite snapshot.
const pushed = run(bin("prisma"), ["db", "push", "--skip-generate"], {
  fatal: !isHostedOrProduction(),
});
if (!pushed) {
  console.error("[ensure-pilot-seed] prisma db push failed");
  process.exit(1);
}

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

try {
  const farms = await prisma.farm.count();
  if (farms === 0) {
    console.log("[ensure-pilot-seed] empty database — running runtime pilot seed");
    const seeded = run(process.execPath, [runtimeSeed], {
      fatal: false,
      // Only pass the boot-time secret — never a value Prisma loaded from a local .env.
      env: { ...process.env, PILOT_PASSWORD: pilotPasswordAtBoot },
    });
    if (!seeded) {
      console.error(
        "[ensure-pilot-seed] runtime seed failed — starting with empty schema so the app can still boot.",
      );
    }
  } else {
    console.log("[ensure-pilot-seed] database already has farms — skipping seed");
  }
} catch (err) {
  console.error("[ensure-pilot-seed] could not inspect database", err);
  // Hosted: only fatal if the DB file never appeared.
  if (isHostedOrProduction()) {
    if (!existsSync(hostedDbPath)) process.exit(1);
    console.error("[ensure-pilot-seed] continuing boot with existing /tmp DB despite inspect error");
  } else {
    process.exit(1);
  }
} finally {
  await prisma.$disconnect();
}
