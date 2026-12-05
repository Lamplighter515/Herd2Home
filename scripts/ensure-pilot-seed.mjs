/**
 * Runtime helper: ensure SQLite is ready for the pilot.
 *
 * Hosted / production:
 *   - Always use file:/tmp/herd2home.db
 *   - Copy committed server-assets/pilot-seed.bin when missing (no prisma/tsx CLI)
 *   - Prefer a strong PILOT_PASSWORD and re-hash nathan@herd2home.local
 *   - Never block cold start after the DB file is in place — shop must load even if
 *     the operator secret is weak/missing (login simply won't match until fixed)
 *
 * Local:
 *   - prisma db push + seed when empty (existing developer flow)
 *
 * Exit 0 when the DB file is usable; exit 1 only when we cannot provide a DB.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Server-only asset (blocked from HTTP in proxy). Not under public/ or data/. */
const packedSeed = path.join(projectRoot, "server-assets", "pilot-seed.bin");
const hostedDbPath = "/tmp/herd2home.db";
const MIN_PILOT_PASSWORD_LEN = 14;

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

function passwordStrengthIssues(password) {
  const issues = [];
  if (password.length < MIN_PILOT_PASSWORD_LEN) {
    issues.push(`shorter than ${MIN_PILOT_PASSWORD_LEN} characters`);
  }
  if (!/[a-z]/.test(password)) issues.push("missing lowercase");
  if (!/[A-Z]/.test(password)) issues.push("missing uppercase");
  if (!/\d/.test(password)) issues.push("missing number");
  return issues;
}

async function syncPilotPassword(prisma, password) {
  const bcrypt = require("bcryptjs");
  const hash = await bcrypt.hash(password, 10);
  const updated = await prisma.user.updateMany({
    where: { email: "nathan@herd2home.local" },
    data: { passwordHash: hash },
  });
  if (updated.count < 1) {
    throw new Error("pilot operator user nathan@herd2home.local missing from packed seed");
  }
  console.log("[ensure-pilot-seed] set pilot password for nathan@herd2home.local");
}

console.log("[ensure-pilot-seed] DATABASE_URL=", process.env.DATABASE_URL);

if (isHostedOrProduction() && existsSync(packedSeed)) {
  // Capture before PrismaClient loads a local .env (hosted has no .env; secrets come from the platform).
  const pilotPassword = process.env.PILOT_PASSWORD?.trim() || "";

  // Always materialize the DB first so shop pages can boot even if secrets are wrong.
  if (!existsSync(hostedDbPath)) {
    copyFileSync(packedSeed, hostedDbPath);
    console.log("[ensure-pilot-seed] copied packed seed to", hostedDbPath);
  } else {
    console.log("[ensure-pilot-seed] using existing", hostedDbPath);
  }

  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const users = await prisma.user.count();
    console.log("[ensure-pilot-seed] hosted users=", users);

    if (!pilotPassword) {
      console.error(
        "[ensure-pilot-seed] PILOT_PASSWORD unset — app will boot, but farm login will not work until the secret is bound.",
      );
    } else {
      const issues = passwordStrengthIssues(pilotPassword);
      if (issues.length) {
        console.warn(
          "[ensure-pilot-seed] PILOT_PASSWORD is weak (",
          issues.join(", "),
          ") — syncing anyway so the app can boot; strengthen the secret when you can.",
        );
      }
      await syncPilotPassword(prisma, pilotPassword);
    }
  } catch (err) {
    console.error("[ensure-pilot-seed] hosted DB open/sync failed", err);
    // DB file exists — still allow start so /shop can serve.
    if (!existsSync(hostedDbPath)) process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
  process.exit(0);
}

if (isHostedOrProduction() && !existsSync(packedSeed)) {
  console.error("[ensure-pilot-seed] production missing packed seed at", packedSeed);
  process.exit(1);
}

// Local / non-hosted path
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
        "[ensure-pilot-seed] seed failed — starting with empty schema. Check PILOT_PASSWORD and retry.",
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
