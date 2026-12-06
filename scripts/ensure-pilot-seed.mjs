/**
 * Ensure SQLite schema + minimal pilot sample data.
 *
 * Hosted / production:
 *   - Always file:/tmp/herd2home.db (plain path — no query-string filename traps)
 *   - Incomplete DBs are wiped (pilot /tmp data is disposable)
 *   - schema.sql via node:sqlite, then prisma db push for sync
 *   - Prisma hard-check that User/Farm/FarmMembership/Session are queryable
 *   - Writes /tmp/herd2home-db-ready.json (ok true/false)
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
const hostedDbPath = "/tmp/herd2home.db";
const readyPath = "/tmp/herd2home-db-ready.json";
const lockPath = "/tmp/herd2home-db.lock";
const runtimeSeed = path.join(projectRoot, "scripts", "seed-pilot-runtime.mjs");
const schemaSqlPath = path.join(projectRoot, "scripts", "schema.sql");
const prismaJs = path.join(projectRoot, "node_modules", "prisma", "build", "index.js");
const pilotPasswordAtBoot = process.env.PILOT_PASSWORD?.trim() || "";

const REQUIRED_TABLES = ["User", "Farm", "FarmMembership", "Session"];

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
 *
 * H2H_ENSURE_IF_LOCKED:
 *   wait (default for start.mjs) — wait up to 30s, then soft-fail
 *   skip (instrumentation / sibling workers) — if locked, exit 0 when ready or skip work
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
      // Stale lock older than 60s → steal.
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
        // Another worker is ensuring — do not block Next register() for 30s.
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
  // Sibling ensure in progress (or just finished). Do not exit 1 — that used to
  // throw from instrumentation and take the whole app down.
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
  // Soft-fail: leave a not-ready marker but exit 0 so start.mjs still serves.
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

/** Plain file URL only — never put options into the path segment. */
function resolveDatabaseUrl() {
  if (isHostedOrProduction()) return `file:${hostedDbPath}`;
  if (process.env.DATABASE_URL?.trim()) {
    const raw = process.env.DATABASE_URL.trim();
    // Strip accidental query options from file path for consistency.
    if (raw.startsWith("file:")) return `file:${raw.replace(/^file:/, "").split("?")[0]}`;
    return raw;
  }
  return "file:./dev.db";
}

function sqliteFileFromUrl(url) {
  const raw = url.replace(/^file:/, "").split("?")[0];
  if (raw.startsWith("/")) return raw;
  return path.resolve(projectRoot, "prisma", raw.replace(/^\.\//, ""));
}

process.env.DATABASE_URL = resolveDatabaseUrl();
const dbFile = isHostedOrProduction()
  ? hostedDbPath
  : sqliteFileFromUrl(process.env.DATABASE_URL);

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

function removeDbFiles(filePath) {
  for (const p of [filePath, `${filePath}-wal`, `${filePath}-shm`, `${filePath}-journal`]) {
    try {
      if (existsSync(p)) unlinkSync(p);
    } catch (err) {
      console.warn("[ensure-pilot-seed] could not remove", p, err);
    }
  }
}

function tableColumns(db, table) {
  try {
    return db.prepare(`PRAGMA table_info("${table}")`).all().map((r) => r.name);
  } catch {
    return [];
  }
}

function schemaComplete(db) {
  for (const table of REQUIRED_TABLES) {
    const row = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
      .get(table);
    if (!row) return { ok: false, reason: `missing table ${table}` };
  }
  const farmCols = tableColumns(db, "Farm");
  for (const col of ["tagline", "about", "slug", "city", "county", "state"]) {
    if (!farmCols.includes(col)) return { ok: false, reason: `Farm missing ${col}` };
  }
  const userCols = tableColumns(db, "User");
  for (const col of ["email", "name", "passwordHash"]) {
    if (!userCols.includes(col)) return { ok: false, reason: `User missing ${col}` };
  }
  return { ok: true, reason: "complete" };
}

function applySchemaWithNodeSqlite({ forceFresh = false } = {}) {
  if (!existsSync(schemaSqlPath)) {
    console.error("[ensure-pilot-seed] missing", schemaSqlPath);
    recordBootStep("schema:node-sqlite", false, "missing schema.sql");
    return false;
  }
  try {
    const { DatabaseSync } = require("node:sqlite");

    if (!forceFresh && existsSync(dbFile)) {
      const probe = new DatabaseSync(dbFile);
      try {
        probe.exec("PRAGMA foreign_keys = ON;");
        const check = schemaComplete(probe);
        if (check.ok) {
          try {
            probe.exec("PRAGMA journal_mode = DELETE;");
          } catch {
            // best-effort
          }
          console.log("[ensure-pilot-seed] schema already present in", dbFile);
          recordBootStep("schema:node-sqlite", true, "already present");
          return true;
        }
        console.warn("[ensure-pilot-seed] incomplete schema:", check.reason, "— wiping");
        forceFresh = true;
      } finally {
        probe.close();
      }
    }

    if (forceFresh) {
      console.warn("[ensure-pilot-seed] wiping incomplete pilot DB", dbFile);
      removeDbFiles(dbFile);
    }

    const db = new DatabaseSync(dbFile);
    try {
      db.exec("PRAGMA foreign_keys = ON;");
      try {
        db.exec("PRAGMA journal_mode = DELETE;");
      } catch {
        // best-effort — avoid WAL visibility races across processes
      }
      const sql = readFileSync(schemaSqlPath, "utf8");
      db.exec(sql);
      const after = schemaComplete(db);
      if (!after.ok) {
        recordBootStep("schema:node-sqlite", false, after.reason);
        return false;
      }
      console.log("[ensure-pilot-seed] applied schema.sql via node:sqlite →", dbFile);
      recordBootStep("schema:node-sqlite", true, "applied schema.sql");
      return true;
    } finally {
      db.close();
    }
  } catch (err) {
    console.error("[ensure-pilot-seed] node:sqlite schema apply failed", err);
    recordBootStep("schema:node-sqlite", false, err);
    return false;
  }
}

function applySchemaWithPrismaCli() {
  if (!existsSync(prismaJs)) {
    console.error("[ensure-pilot-seed] prisma JS CLI missing at", prismaJs);
    recordBootStep("schema:prisma-cli", false, "prisma JS CLI missing");
    return false;
  }
  console.log("[ensure-pilot-seed] prisma db push →", process.env.DATABASE_URL);
  const ok = runNode(
    prismaJs,
    ["db", "push", "--skip-generate", "--schema", path.join(projectRoot, "prisma", "schema.prisma")],
    {
      fatal: false,
      env: {
        ...process.env,
        // Prevent .env from pointing push at a different file than the app uses.
        DATABASE_URL: process.env.DATABASE_URL,
      },
    },
  );
  recordBootStep("schema:prisma-cli", ok, ok ? "db push ok" : "db push failed");
  return ok;
}

function writeReady(ok, detail) {
  try {
    writeFileSync(
      readyPath,
      JSON.stringify(
        {
          ok: Boolean(ok),
          at: new Date().toISOString(),
          dbFile,
          databaseUrl: process.env.DATABASE_URL,
          databaseUrlKind: envFlags().databaseUrlKind,
          requiredTables: REQUIRED_TABLES,
          detail: detail ?? null,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error("[ensure-pilot-seed] ready file write failed", err);
  }
}

console.log("[ensure-pilot-seed] DATABASE_URL=", process.env.DATABASE_URL);
console.log("[ensure-pilot-seed] dbFile=", dbFile);
recordBootStep("database-url:resolved", true, `${envFlags().databaseUrlKind} path=${dbFile}`);

let schemaOk = false;
if (isHostedOrProduction()) {
  // SQL first (fast, offline), then always db-push to sync drift when CLI exists.
  schemaOk = applySchemaWithNodeSqlite();
  const pushed = applySchemaWithPrismaCli();
  schemaOk = schemaOk || pushed;
} else {
  schemaOk = applySchemaWithPrismaCli() || applySchemaWithNodeSqlite();
}

if (!schemaOk) {
  console.error("[ensure-pilot-seed] could not create schema");
  recordBootStep("schema:final", false, "could not create schema");
  writeBootStatus({ phase: "ensure-pilot-seed:failed-schema", ok: false });
  writeReady(false, "schema apply failed");
  process.exit(1);
}
recordBootStep("schema:final", true);
writeBootStatus({ phase: "ensure-pilot-seed:schema-ok", ok: true, dbFileExists: existsSync(dbFile) });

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
let prisma = new PrismaClient();

try {
  let missing = await assertPrismaTables(prisma);
  if (missing.length) {
    console.warn("[ensure-pilot-seed] repairing missing tables via wipe:", missing.join(","));
    await prisma.$disconnect().catch(() => undefined);
    const sqlOk = applySchemaWithNodeSqlite({ forceFresh: true });
    applySchemaWithPrismaCli();
    if (!sqlOk) {
      writeReady(false, `missing tables ${missing.join(",")}`);
      writeBootStatus({ phase: "ensure-pilot-seed:failed-table", ok: false });
      process.exit(1);
    }
    prisma = new PrismaClient();
    missing = await assertPrismaTables(prisma);
    if (missing.length) {
      writeReady(false, `still missing ${missing.join(",")}`);
      writeBootStatus({ phase: "ensure-pilot-seed:failed-table", ok: false });
      process.exit(1);
    }
    recordBootStep("schema:repaired", true, "wipe+reapply ok");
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
        DATABASE_URL: process.env.DATABASE_URL,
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
