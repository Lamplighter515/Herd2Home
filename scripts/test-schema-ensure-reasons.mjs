/**
 * Reproduces the hosted ensure contract against local Postgres:
 * 1) Clean DB → ensure succeeds (not schema_ensure_crash)
 * 2) Unreachable URL → specific reason (db_conn_refused / db_host_not_found), never opaque crash
 * 3) Missing URL → database_url_missing
 *
 * Never prints connection strings.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  assert,
  resetPublicSchema,
  testDatabaseUrl,
  wipeReadyFiles,
} from "./test-helpers.mjs";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const databaseUrl = testDatabaseUrl();

wipeReadyFiles();
await resetPublicSchema(databaseUrl);

process.env.DATABASE_URL = databaseUrl;
process.env.CURSOR_APP_ID = process.env.CURSOR_APP_ID || "test-schema-ensure";
process.env.NODE_ENV = "production";

// Boot migrate once (same as hosted start), then exercise ensureDbSchema in-process.
const migrate = require("node:child_process").spawnSync(
  process.execPath,
  [path.join(projectRoot, "scripts/migrate.mjs")],
  {
    cwd: projectRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
  },
);
assert(migrate.status === 0, `migrate exited ${migrate.status}`);

const ensureUrl = pathToFileURL(path.join(projectRoot, "src/lib/ensure-schema.ts")).href;
const { ensureDbSchema, resetEnsureSchemaCacheForTests } = await import(ensureUrl);

resetEnsureSchemaCacheForTests();
const ok = await ensureDbSchema();
assert(ok.ok === true, `expected schema ok, got ${ok.reason} via=${ok.via}`);
assert(ok.reason !== "schema_ensure_crash", "must not return schema_ensure_crash on healthy DB");
console.log("[test-schema-ensure-reasons] healthy ensure ok via=", ok.via, "reason=", ok.reason);

// Unreachable host — expect a classified reason, not schema_ensure_crash.
resetEnsureSchemaCacheForTests();
process.env.DATABASE_URL = "postgresql://no_user:no_pass@127.0.0.1:1/no_db";
const bad = await ensureDbSchema();
assert(bad.ok === false, "unreachable DB should fail");
assert(
  bad.reason !== "schema_ensure_crash",
  `expected classified reason, got ${bad.reason}`,
);
assert(
  /db_conn_refused|db_conn_timeout|db_host_not_found|db_auth_failed|db_error:/.test(bad.reason),
  `unexpected bad reason ${bad.reason}`,
);
console.log("[test-schema-ensure-reasons] unreachable reason=", bad.reason);

// Missing URL
resetEnsureSchemaCacheForTests();
delete process.env.DATABASE_URL;
const missing = await ensureDbSchema();
assert(missing.ok === false, "missing URL should fail");
assert(missing.reason === "database_url_missing", `got ${missing.reason}`);
console.log("[test-schema-ensure-reasons] missing-url ok");

// Prove the old createRequire path fails when resolution root is wrong (regression guard).
try {
  const { createRequire: cr } = await import("node:module");
  const badRequire = cr("/tmp/package.json");
  badRequire("pg");
  console.error("[test-schema-ensure-reasons] FAIL: createRequire(pg) should have thrown");
  process.exit(1);
} catch (err) {
  const code = err && typeof err === "object" && "code" in err ? err.code : "";
  assert(code === "MODULE_NOT_FOUND", `expected MODULE_NOT_FOUND, got ${code}`);
  console.log(
    "[test-schema-ensure-reasons] confirmed createRequire(pg) from /tmp throws MODULE_NOT_FOUND",
  );
}

console.log("[test-schema-ensure-reasons] PASS");
