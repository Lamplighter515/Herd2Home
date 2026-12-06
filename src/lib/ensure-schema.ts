/**
 * Lazy, idempotent Postgres schema ensure for hosted instances.
 *
 * Build-time scripts/migrate.mjs applies migrations/*.sql when DATABASE_URL
 * is set. Request paths still call ensureDbSchema() so a cold instance that
 * raced boot can catch up without SQLite /tmp or node:sqlite.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { databaseUrlKind, resolveDatabaseUrl } from "@/lib/db-env";

export type EnsureSchemaResult = {
  ok: boolean;
  /** Non-sensitive machine reason for signup redirects / logs. */
  reason: string;
  via?: "cache" | "migrations" | "already" | "missing-url";
};

const REQUIRED_TABLES = ["User", "Farm", "FarmMembership", "Session"] as const;
const READY_PATH = "/tmp/herd2home-db-ready.json";

type GlobalSchema = {
  h2hSchemaPromise?: Promise<EnsureSchemaResult>;
  h2hSchemaResult?: EnsureSchemaResult;
};

const g = globalThis as unknown as GlobalSchema;

function migrationsDir(): string {
  return path.join(process.cwd(), "migrations");
}

function listMigrationFiles(): string[] {
  const dir = migrationsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

function writeReady(ok: boolean, detail: string, via?: string) {
  try {
    writeFileSync(
      READY_PATH,
      JSON.stringify(
        {
          ok,
          at: new Date().toISOString(),
          databaseUrlKind: databaseUrlKind(),
          detail,
          via: via ?? null,
        },
        null,
        2,
      ),
    );
  } catch {
    // ready file is optional diagnostics
  }
}

async function tablesPresent(client: {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Array<{ table_name: string }> }>;
}): Promise<string[]> {
  const present: string[] = [];
  for (const name of REQUIRED_TABLES) {
    const { rows } = await client.query(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_name = $1`,
      [name],
    );
    if (rows.length) present.push(name);
  }
  return present;
}

async function applyMigrationsWithPg(connectionString: string): Promise<EnsureSchemaResult> {
  const require = createRequire(path.join(process.cwd(), "package.json"));
  const pg = require("pg") as typeof import("pg");
  const files = listMigrationFiles();
  if (files.length === 0) {
    return { ok: false, reason: "schema_migrations_missing", via: "migrations" };
  }

  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL_UNPOOLED?.trim() || connectionString,
  });

  try {
    await client.connect();
    await client.query("set lock_timeout = '60s'");
    await client.query("select pg_advisory_lock(7272741)");
    await client.query(
      "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
    );

    const done = new Set(
      (await client.query("select name from schema_migrations")).rows.map(
        (r: { name: string }) => r.name,
      ),
    );

    let applied = 0;
    for (const file of files.filter((f) => !done.has(f))) {
      await client.query("begin");
      try {
        const sql = readFileSync(path.join(migrationsDir(), file), "utf8");
        await client.query(sql);
        await client.query("insert into schema_migrations (name) values ($1)", [file]);
        await client.query("commit");
        applied += 1;
        console.log(`[ensure-schema] applied ${file}`);
      } catch (err) {
        await client.query("rollback");
        throw err;
      }
    }

    const present = await tablesPresent(client);
    const missing = REQUIRED_TABLES.filter((t) => !present.includes(t));
    if (missing.length) {
      return {
        ok: false,
        reason: `schema_missing_${missing[0].toLowerCase()}`,
        via: "migrations",
      };
    }

    return {
      ok: true,
      reason: applied > 0 ? "schema_applied" : "schema_ok",
      via: applied > 0 ? "migrations" : "already",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[ensure-schema] postgres migrate failed", message.slice(0, 300));
    return { ok: false, reason: "schema_migrate_failed", via: "migrations" };
  } finally {
    try {
      await client.end();
    } catch {
      // ignore
    }
  }
}

async function runEnsureOnce(): Promise<EnsureSchemaResult> {
  const url = resolveDatabaseUrl();
  if (!url) {
    console.error("[ensure-schema] DATABASE_URL unset or not Postgres");
    writeReady(false, "database_url_missing");
    return { ok: false, reason: "database_url_missing", via: "missing-url" };
  }

  console.log(
    "[ensure-schema] ensuring postgres schema",
    `kind=${databaseUrlKind(url)}`,
    `cwd=${process.cwd()}`,
  );

  const result = await applyMigrationsWithPg(url);
  writeReady(result.ok, result.reason, result.via);
  return result;
}

/**
 * Idempotent schema ensure — safe to call on every request.
 * Result is cached on globalThis for the process lifetime.
 */
export async function ensureDbSchema(): Promise<EnsureSchemaResult> {
  if (g.h2hSchemaResult?.ok) {
    return { ...g.h2hSchemaResult, via: "cache" };
  }
  if (!g.h2hSchemaPromise) {
    g.h2hSchemaPromise = runEnsureOnce()
      .then((result) => {
        g.h2hSchemaResult = result;
        if (!result.ok) {
          // Allow retry on next request after a failure.
          g.h2hSchemaPromise = undefined;
        }
        return result;
      })
      .catch((err) => {
        g.h2hSchemaPromise = undefined;
        const message = err instanceof Error ? err.message : String(err);
        console.error("[ensure-schema] unexpected", message.slice(0, 300));
        return { ok: false, reason: "schema_ensure_crash" } satisfies EnsureSchemaResult;
      });
  }
  return g.h2hSchemaPromise;
}

/** Test helper — clears the in-process cache. */
export function resetEnsureSchemaCacheForTests() {
  g.h2hSchemaPromise = undefined;
  g.h2hSchemaResult = undefined;
}
