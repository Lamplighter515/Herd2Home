/**
 * Ensure SQLite schema + minimal pilot sample data.
 *
 * Hosted / production:
 *   - file:/tmp/herd2home.db
 *   - Apply scripts/schema.sql via node:sqlite (no shell prisma shim)
 *   - Fall back to `node …/prisma/build/index.js db push` if needed
 *   - scripts/seed-pilot-runtime.mjs for fake farm/herd rows
 *   - Never crash after a usable schema exists
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { envFlags, ensureTmpDir, recordBootStep, writeBootStatus } from "./boot-status.mjs";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hostedDbPath = "/tmp/herd2home.db";
const runtimeSeed = path.join(projectRoot, "scripts", "seed-pilot-runtime.mjs");
const schemaSqlPath = path.join(projectRoot, "scripts", "schema.sql");
const prismaJs = path.join(projectRoot, "node_modules", "prisma", "build", "index.js");
const pilotPasswordAtBoot = process.env.PILOT_PASSWORD?.trim() || "";

ensureTmpDir();
writeBootStatus({
  phase: "ensure-pilot-seed:start",
  env: envFlags(),
});
recordBootStep("ensure-pilot-seed:entered", true);

function isHostedOrProduction() {
  return Boolean(process.env.CURSOR_APP_ID) || process.env.NODE_ENV === "production";
}

function withSqliteLimits(url) {
  if (!url.startsWith("file:")) return url;
  if (url.includes("connection_limit=")) return url;
  return url.includes("?") ? `${url}&connection_limit=1` : `${url}?connection_limit=1`;
}

function resolveDatabaseUrl() {
  if (isHostedOrProduction()) return withSqliteLimits(`file:${hostedDbPath}`);
  if (process.env.DATABASE_URL?.trim()) return withSqliteLimits(process.env.DATABASE_URL.trim());
  return withSqliteLimits("file:./dev.db");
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

const REQUIRED_TABLES = ["User", "Farm", "FarmMembership", "Session"];
const REQUIRED_FARM_COLUMNS = ["tagline", "about", "slug", "city", "county", "state"];
const REQUIRED_USER_COLUMNS = ["email", "name", "passwordHash"];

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
  for (const col of REQUIRED_FARM_COLUMNS) {
    if (!farmCols.includes(col)) return { ok: false, reason: `Farm missing ${col}` };
  }
  const userCols = tableColumns(db, "User");
  for (const col of REQUIRED_USER_COLUMNS) {
    if (!userCols.includes(col)) return { ok: false, reason: `User missing ${col}` };
  }
  return { ok: true, reason: "complete" };
}

function applySchemaWithNodeSqlite() {
  if (!existsSync(schemaSqlPath)) {
    console.error("[ensure-pilot-seed] missing", schemaSqlPath);
    recordBootStep("schema:node-sqlite", false, "missing schema.sql");
    return false;
  }
  try {
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(dbFile);
    try {
      db.exec("PRAGMA foreign_keys = ON;");
      try {
        db.exec("PRAGMA journal_mode = WAL;");
      } catch {
        // WAL is best-effort on some hosts
      }
      const check = schemaComplete(db);
      if (check.ok) {
        console.log("[ensure-pilot-seed] schema already present in", dbFile);
        recordBootStep("schema:node-sqlite", true, "already present");
        return true;
      }
      console.warn("[ensure-pilot-seed] incomplete schema:", check.reason);
      // Empty DB → apply SQL. Partial/drifted DB → force Prisma db push below.
      const farmRow = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='Farm'")
        .get();
      if (!farmRow) {
        const sql = readFileSync(schemaSqlPath, "utf8");
        db.exec(sql);
        const after = schemaComplete(db);
        if (after.ok) {
          console.log("[ensure-pilot-seed] applied schema.sql via node:sqlite →", dbFile);
          recordBootStep("schema:node-sqlite", true, "applied schema.sql");
          return true;
        }
      }
      recordBootStep("schema:node-sqlite", false, check.reason);
      return false;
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
  console.log("[ensure-pilot-seed] falling back to node prisma db push");
  const ok = runNode(
    prismaJs,
    ["db", "push", "--skip-generate", "--schema", path.join(projectRoot, "prisma", "schema.prisma")],
    { fatal: false, env: process.env },
  );
  recordBootStep("schema:prisma-cli", ok, ok ? "db push ok" : "db push failed");
  return ok;
}

console.log("[ensure-pilot-seed] DATABASE_URL=", process.env.DATABASE_URL);
recordBootStep("database-url:resolved", true, envFlags().databaseUrlKind);

let schemaOk = false;
if (isHostedOrProduction()) {
  schemaOk = applySchemaWithNodeSqlite() || applySchemaWithPrismaCli();
} else {
  schemaOk = applySchemaWithPrismaCli() || applySchemaWithNodeSqlite();
}

if (!schemaOk) {
  console.error("[ensure-pilot-seed] could not create schema");
  recordBootStep("schema:final", false, "could not create schema");
  writeBootStatus({ phase: "ensure-pilot-seed:failed-schema", ok: false });
  process.exit(1);
}
recordBootStep("schema:final", true);
writeBootStatus({ phase: "ensure-pilot-seed:schema-ok", ok: true, dbFileExists: existsSync(dbFile) });

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

try {
  const farms = await prisma.farm.count();
  recordBootStep("seed:farm-count", true, `farms=${farms}`);
  if (farms === 0) {
    console.log("[ensure-pilot-seed] empty database — running runtime pilot seed");
    const seeded = runNode(runtimeSeed, [], {
      fatal: false,
      env: { ...process.env, PILOT_PASSWORD: pilotPasswordAtBoot },
    });
    if (!seeded) {
      console.error(
        "[ensure-pilot-seed] runtime seed failed — starting with empty schema so the app can still boot.",
      );
      recordBootStep("seed:runtime", false, "runtime seed failed; continuing");
    } else {
      recordBootStep("seed:runtime", true, "runtime seed ok");
    }
  } else {
    console.log("[ensure-pilot-seed] database already has farms — skipping seed");
    recordBootStep("seed:runtime", true, "skipped; farms already present");
  }
  // Prove User/Farm writes work — signup fails hard if this cannot run.
  try {
    const probeSlug = `boot-write-probe-${Date.now().toString(36)}`;
    const farm = await prisma.farm.create({
      data: {
        name: "Boot Write Probe",
        slug: probeSlug,
        city: "Probe",
        county: "Probe",
        state: "IN",
        tagline: "probe",
        about: "probe",
      },
    });
    await prisma.farm.delete({ where: { id: farm.id } });
    recordBootStep("probe:farm-write", true, "ok");
  } catch (probeErr) {
    console.error("[ensure-pilot-seed] farm write probe failed", probeErr);
    recordBootStep("probe:farm-write", false, probeErr);
  }

  writeBootStatus({
    phase: "ensure-pilot-seed:done",
    ok: true,
    farmCount: farms,
    hasPilotPassword: Boolean(pilotPasswordAtBoot),
  });
} catch (err) {
  console.error("[ensure-pilot-seed] could not inspect/seed database", err);
  recordBootStep("seed:inspect", false, err);
  if (!existsSync(dbFile)) {
    writeBootStatus({ phase: "ensure-pilot-seed:failed-missing-db", ok: false });
    process.exit(1);
  }
  console.error("[ensure-pilot-seed] continuing boot with existing DB file");
  writeBootStatus({ phase: "ensure-pilot-seed:continue-existing-db", ok: true });
} finally {
  await prisma.$disconnect();
}
