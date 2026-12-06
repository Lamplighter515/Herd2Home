/**
 * Shared helpers for Postgres persistence tests.
 * Never prints DATABASE_URL.
 */
import { spawnSync } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}

export function testDatabaseUrl() {
  const url = process.env.H2H_TEST_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim() || "";
  assert(
    url,
    "Set H2H_TEST_DATABASE_URL or DATABASE_URL to a local Postgres URL for tests",
  );
  assert(!url.startsWith("file:"), "test DATABASE_URL must be Postgres, not SQLite");
  assert(/^postgres(ql)?:\/\//i.test(url), "test DATABASE_URL must look like postgres://...");
  return url;
}

export async function resetPublicSchema(connectionString) {
  const pg = require("pg");
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query("drop schema if exists public cascade");
    await client.query("create schema public");
    await client.query("grant all on schema public to public");
  } finally {
    await client.end();
  }
}

export function wipeReadyFiles() {
  for (const p of ["/tmp/herd2home-db-ready.json", "/tmp/herd2home-db.lock"]) {
    try {
      if (existsSync(p)) unlinkSync(p);
    } catch {
      // ignore
    }
  }
}

export function runEnsure(databaseUrl, extraEnv = {}) {
  const script = path.join(projectRoot, "scripts/ensure-pilot-seed.mjs");
  const result = spawnSync(process.execPath, [script], {
    stdio: "inherit",
    cwd: projectRoot,
    env: {
      ...process.env,
      ...extraEnv,
      DATABASE_URL: databaseUrl,
      CURSOR_APP_ID: extraEnv.CURSOR_APP_ID || "test-persistence",
      NODE_ENV: "production",
      PILOT_PASSWORD: extraEnv.PILOT_PASSWORD || "test-pilot-password-ok",
      H2H_ENSURE_IF_LOCKED: "wait",
    },
  });
  return result.status ?? 1;
}

export { projectRoot, require };
