/**
 * Ensure Postgres schema + minimal pilot sample data.
 *
 * Hosted / production:
 *   - Uses platform DATABASE_URL (Postgres). Never falls back to /tmp SQLite.
 *   - Applies migrations/*.sql via scripts/migrate.mjs (idempotent)
 *   - Prisma hard-check that User/Farm/FarmMembership/Session are queryable
 *   - Seeds sample farms only when farm count is 0
 *   - Writes /tmp/herd2home-db-ready.json (ok true/false) for diagnostics
 *
 * Callers must not crash the HTTP server on failure:
 *   - start.mjs always spawns Next even if this script exits non-zero
 *   - instrumentation must never throw (sibling workers use H2H_ENSURE_IF_LOCKED=skip)
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
  closeSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  envFlags,
  ensureTmpDir,
  recordBootStep,
  writeBootStatus,
} from "./boot-status.mjs";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readyPath = "/tmp/herd2home-db-ready.json";
const lockPath = "/tmp/herd2home-db.lock";
const runtimeSeed = path.join(projectRoot, "scripts", "seed-pilot-runtime.mjs");
const migrateScript = path.join(projectRoot, "scripts", "migrate.mjs");
const REQUIRED_TABLES = ["User", "Farm", "FarmMembership", "Session"];
const pilotPasswordAtBoot = process.env.PILOT_PASSWORD?.trim() || "";

ensureTmpDir();
writeBootStatus({
  phase: "ensure-pilot-seed:start",
  env: envFlags(),
  steps: [],
});
recordBootStep("ensure-pilot-seed:entered", true);

/**
 * Exclusive boot lock so start.mjs + instrumentation never half-apply schema together.
 * Returns: "acquired" | "skipped" | "failed"
 */
function acquireBootLock() {
  const mode = (process.env.H2H_ENSURE_IF_LOCKED || "wait").toLowerCase();
  const started = Date.now();
  const maxWait = mode === "skip" ? 2_000 : 30_000;

  while (Date.now() - started < maxWait) {
    try {
      const fd = openSync(lockPath, "wx");
      writeFileSync(fd, `${process.pid} ${new Date().toISOString()}\n`);
      closeSync(fd);
      return "acquired";
    } catch (err) {
      const code = err && typeof err === "object" && "code" in err ? err.code : "";
      if (code !== "EEXIST") {
        console.error("[ensure-pilot-seed] lock open failed", err);
        return "failed";
      }
      try {
        const { statSync } = require("node:fs");
        const age = Date.now() - statSync(lockPath).mtimeMs;
        if (age > 60_000) {
          unlinkSync(lockPath);
          continue;
        }
      } catch {
        // retry
      }
      if (mode === "skip") {
        return "skipped";
      }
      spawnSync("sleep", ["0.2"], { stdio: "ignore" });
    }
  }
  console.error("[ensure-pilot-seed] could not acquire boot lock", lockPath, `mode=${mode}`);
  return mode === "skip" ? "skipped" : "failed";
}

function releaseBootLock() {
  try {
    if (existsSync(lockPath)) unlinkSync(lockPath);
  } catch {
    // ignore
  }
}

function readyAlreadyOk() {
  try {
    if (!existsSync(readyPath)) return false;
    const ready = JSON.parse(readFileSync(readyPath, "utf8"));
    return Boolean(ready?.ok);
  } catch {
    return false;
  }
}

const lockState = acquireBootLock();
if (lockState === "skipped") {
  const ok = readyAlreadyOk();
  console.log(
    "[ensure-pilot-seed] lock held by another process — skipping",
    ok ? "(ready already ok)" : "(ready not yet; continuing without blocking serve)",
  );
  recordBootStep("ensure-pilot-seed:lock-skip", true, ok ? "ready ok" : "skipped locked");
  writeBootStatus({
    phase: "ensure-pilot-seed:skipped-lock",
    ok,
    detail: "lock held; instrumentation/worker skip",
  });
  process.exit(0);
}
if (lockState !== "acquired") {
  console.error("[ensure-pilot-seed] lock failed — continuing degraded (exit 0)");
  recordBootStep("ensure-pilot-seed:lock-failed", false, "lock failed; degraded");
  try {
    writeFileSync(
      readyPath,
      JSON.stringify(
        {
          ok: false,
          at: new Date().toISOString(),
          detail: "lock failed; degraded boot",
        },
        null,
        2,
      ),
    );
  } catch {
    // ignore
  }
  writeBootStatus({ phase: "ensure-pilot-seed:failed-lock-degraded", ok: false });
  process.exit(0);
}
process.on("exit", releaseBootLock);

function isHostedOrProduction() {
  return Boolean(process.env.CURSOR_APP_ID) || process.env.NODE_ENV === "production";
}

function resolveDatabaseUrl() {
  const raw = process.env.DATABASE_URL?.trim() ?? "";
  if (!raw) return "";
  if (raw.startsWith("file:")) {
    console.error(
      "[ensure-pilot-seed] refusing file: DATABASE_URL — Postgres required (hosted uses platform DATABASE_URL)",
    );
    return "";
  }
  return raw;
}

const databaseUrl = resolveDatabaseUrl();
if (!databaseUrl) {
  console.error("[ensure-pilot-seed] DATABASE_URL unset or invalid");
  recordBootStep("database-url:resolved", false, "unset or file:");
  writeBootStatus({ phase: "ensure-pilot-seed:failed-url", ok: false });
  writeReady(false, "database_url_missing");
  process.exit(1);
}
process.env.DATABASE_URL = databaseUrl;

function runNode(script, args, { fatal = true, env = process.env } = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    stdio: "inherit",
    env,
    cwd: projectRoot,
    shell: false,
  });
  if (result.error) {
    console.error("[ensure-pilot-seed] failed to spawn", script, result.error);
    if (fatal) process.exit(1);
    return false;
  }
  if (result.status !== 0) {
    if (fatal) process.exit(result.status ?? 1);
    return false;
  }
  return true;
}

function writeReady(ok, detail) {
  try {
    writeFileSync(
      readyPath,
      JSON.stringify(
        {
          ok: Boolean(ok),
          at: new Date().toISOString(),
          databaseUrlKind: envFlags().databaseUrlKind,
          requiredTables: REQUIRED_TABLES,
          detail: detail ?? null,
          hosted: isHostedOrProduction(),
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error("[ensure-pilot-seed] ready file write failed", err);
  }
}

console.log("[ensure-pilot-seed] databaseUrlKind=", envFlags().databaseUrlKind);
recordBootStep("database-url:resolved", true, envFlags().databaseUrlKind);

let migrated = false;
for (let attempt = 1; attempt <= 3; attempt++) {
  migrated = runNode(migrateScript, [], {
    fatal: false,
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
  recordBootStep(
    `schema:migrate:attempt${attempt}`,
    migrated,
    migrated ? "migrate ok" : "migrate failed",
  );
  if (migrated) break;
  console.error(`[ensure-pilot-seed] migrate attempt ${attempt}/3 failed — retrying`);
  spawnSync("sleep", [String(attempt)], { stdio: "ignore" });
}
recordBootStep("schema:migrate", migrated, migrated ? "migrate ok" : "migrate failed after retries");
if (!migrated) {
  writeReady(false, "migrate failed");
  writeBootStatus({ phase: "ensure-pilot-seed:failed-schema", ok: false });
  process.exit(1);
}
recordBootStep("schema:final", true);
writeBootStatus({ phase: "ensure-pilot-seed:schema-ok", ok: true });

async function assertPrismaTables(client) {
  const missing = [];
  for (const table of REQUIRED_TABLES) {
    try {
      await client.$queryRawUnsafe(`SELECT 1 AS ok FROM "${table}" LIMIT 1`);
      recordBootStep(`prisma:table:${table}`, true, "queryable");
    } catch (err) {
      console.error(`[ensure-pilot-seed] Prisma cannot query ${table}`, err);
      recordBootStep(`prisma:table:${table}`, false, err);
      missing.push(table);
    }
  }
  return missing;
}

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

try {
  const missing = await assertPrismaTables(prisma);
  if (missing.length) {
    writeReady(false, `missing tables ${missing.join(",")}`);
    writeBootStatus({ phase: "ensure-pilot-seed:failed-table", ok: false });
    process.exit(1);
  }

  const farms = await prisma.farm.count();
  const users = await prisma.user.count();
  recordBootStep("seed:farm-count", true, `farms=${farms} users=${users}`);
  if (farms === 0) {
    console.log("[ensure-pilot-seed] empty database — running runtime pilot seed");
    const seeded = runNode(runtimeSeed, [], {
      fatal: false,
      env: {
        ...process.env,
        PILOT_PASSWORD: pilotPasswordAtBoot,
        DATABASE_URL: databaseUrl,
      },
    });
    if (!seeded) {
      console.error(
        "[ensure-pilot-seed] runtime seed failed — starting with empty schema so signup can still create farms.",
      );
      recordBootStep("seed:runtime", false, "runtime seed failed; continuing");
    } else {
      recordBootStep("seed:runtime", true, "runtime seed ok");
    }
  } else {
    console.log("[ensure-pilot-seed] database already has farms — skipping seed");
    recordBootStep("seed:runtime", true, "skipped; farms already present");
  }

  // Prove User + FarmMembership writes (the signup path).
  try {
    const probeEmail = `boot-probe-${Date.now()}@herd2home.local`;
    const farm = await prisma.farm.create({
      data: {
        name: "Boot Write Probe",
        slug: `boot-write-probe-${Date.now().toString(36)}`,
        city: "Probe",
        county: "Probe",
        state: "IN",
        tagline: "probe",
        about: "probe",
      },
    });
    const user = await prisma.user.create({
      data: {
        email: probeEmail,
        name: "Boot Probe",
        passwordHash: "probe-hash-not-for-login",
      },
    });
    await prisma.farmMembership.create({
      data: { userId: user.id, farmId: farm.id, role: "owner" },
    });
    await prisma.farmMembership.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.farm.delete({ where: { id: farm.id } });
    recordBootStep("probe:signup-write", true, "farm+user+membership ok");
  } catch (probeErr) {
    console.error("[ensure-pilot-seed] signup write probe failed", probeErr);
    recordBootStep("probe:signup-write", false, probeErr);
    writeReady(false, "signup write probe failed");
    writeBootStatus({ phase: "ensure-pilot-seed:failed-probe", ok: false });
    process.exit(1);
  }

  writeReady(true, "schema+probe ok");
  writeBootStatus({
    phase: "ensure-pilot-seed:done",
    ok: true,
    farmCount: farms,
    hasPilotPassword: Boolean(pilotPasswordAtBoot),
  });
} catch (err) {
  console.error("[ensure-pilot-seed] could not inspect/seed database", err);
  recordBootStep("seed:inspect", false, err);
  writeReady(false, "inspect failed");
  writeBootStatus({ phase: "ensure-pilot-seed:failed-inspect", ok: false });
  process.exit(1);
} finally {
  await prisma.$disconnect().catch(() => undefined);
}
