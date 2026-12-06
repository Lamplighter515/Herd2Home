/**
 * Lazy, idempotent Postgres schema ensure for hosted instances.
 *
 * Uses a static `pg` import (never createRequire — that threw MODULE_NOT_FOUND
 * in the Next worker and surfaced as schema_ensure_crash even when boot migrate
 * had already succeeded). Fast-path: if required tables already exist via Prisma,
 * skip migrate. Otherwise apply migrations/*.sql with retries.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { classifyDbError, redactDbMessage } from "@/lib/db-errors";
import { databaseUrlKind, resolveDatabaseUrl } from "@/lib/db-env";
import { pgConnectionConfig } from "@/lib/pg-config";

export type EnsureSchemaResult = {
  ok: boolean;
  /** Non-sensitive machine reason for signup redirects / logs. */
  reason: string;
  via?: "cache" | "migrations" | "already" | "prisma-fast" | "missing-url";
};

const REQUIRED_TABLES = ["User", "Farm", "FarmMembership", "Session"] as const;
const READY_PATH = "/tmp/herd2home-db-ready.json";
const MIGRATE_ATTEMPTS = 3;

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

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fast path: Prisma engine already talks Postgres — no createRequire. */
async function requiredTablesQueryable(): Promise<boolean> {
  try {
    const { PrismaClient } = await import("@prisma/client");
    const client = new PrismaClient({ log: ["error"] });
    try {
      for (const name of REQUIRED_TABLES) {
        await client.$queryRawUnsafe(`SELECT 1 AS ok FROM "${name}" LIMIT 1`);
      }
      return true;
    } finally {
      await client.$disconnect().catch(() => undefined);
    }
  } catch {
    return false;
  }
}

async function tablesPresent(client: pg.Client): Promise<string[]> {
  const present: string[] = [];
  for (const name of REQUIRED_TABLES) {
    const { rows } = await client.query<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_name = $1`,
      [name],
    );
    if (rows.length) present.push(name);
  }
  return present;
}

async function applyMigrationsOnce(connectionString: string): Promise<EnsureSchemaResult> {
  const files = listMigrationFiles();
  if (files.length === 0) {
    return { ok: false, reason: "schema_migrations_missing", via: "migrations" };
  }

  const client = new pg.Client(pgConnectionConfig(connectionString));
  try {
    await client.connect();
    await client.query("set lock_timeout = '60s'");
    await client.query("select pg_advisory_lock(7272741)");
    await client.query(
      "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
    );

    const done = new Set(
      (await client.query<{ name: string }>("select name from schema_migrations")).rows.map(
        (r) => r.name,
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
  } finally {
    try {
      await client.end();
    } catch {
      // ignore
    }
  }
}

async function applyMigrationsWithRetry(connectionString: string): Promise<EnsureSchemaResult> {
  let last: EnsureSchemaResult = { ok: false, reason: "schema_migrate_failed", via: "migrations" };
  for (let attempt = 1; attempt <= MIGRATE_ATTEMPTS; attempt++) {
    try {
      last = await applyMigrationsOnce(connectionString);
      if (last.ok) return last;
      console.error(
        `[ensure-schema] migrate attempt ${attempt}/${MIGRATE_ATTEMPTS} not ready:`,
        last.reason,
      );
    } catch (err) {
      const reason = classifyDbError(err);
      console.error(
        `[ensure-schema] migrate attempt ${attempt}/${MIGRATE_ATTEMPTS} failed:`,
        reason,
        redactDbMessage(err),
      );
      last = { ok: false, reason, via: "migrations" };
      // Retry transient start/connect issues
      if (
        reason === "db_starting" ||
        reason === "db_conn_refused" ||
        reason === "db_conn_timeout" ||
        reason === "db_too_many_clients"
      ) {
        await sleep(400 * attempt);
        continue;
      }
      return last;
    }
    await sleep(400 * attempt);
  }
  return last;
}

async function runEnsureOnce(): Promise<EnsureSchemaResult> {
  try {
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

    // If boot migrate already applied schema, avoid a second migrate (and any
    // advisory-lock / pooler issues) on the hot signup path.
    if (await requiredTablesQueryable()) {
      const result: EnsureSchemaResult = {
        ok: true,
        reason: "schema_ok",
        via: "prisma-fast",
      };
      writeReady(true, result.reason, result.via);
      return result;
    }

    const result = await applyMigrationsWithRetry(url);
    writeReady(result.ok, result.reason, result.via);
    return result;
  } catch (err) {
    const reason = classifyDbError(err);
    console.error("[ensure-schema] unexpected", reason, redactDbMessage(err));
    writeReady(false, reason);
    return { ok: false, reason, via: "migrations" };
  }
}

/**
 * Idempotent schema ensure — safe to call on every request.
 * Result is cached on globalThis for the process lifetime when ok.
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
          g.h2hSchemaPromise = undefined;
        }
        return result;
      })
      .catch((err) => {
        g.h2hSchemaPromise = undefined;
        const reason = classifyDbError(err);
        console.error("[ensure-schema] promise crash", reason, redactDbMessage(err));
        return { ok: false, reason } satisfies EnsureSchemaResult;
      });
  }
  return g.h2hSchemaPromise;
}

/** Clears the in-process cache (tests + /status refresh). */
export function resetEnsureSchemaCache() {
  g.h2hSchemaPromise = undefined;
  g.h2hSchemaResult = undefined;
}

/** @deprecated Use resetEnsureSchemaCache */
export const resetEnsureSchemaCacheForTests = resetEnsureSchemaCache;
