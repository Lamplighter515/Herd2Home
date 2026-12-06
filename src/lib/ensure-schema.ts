/**
 * Lazy, idempotent SQLite schema ensure for hosted instances.
 *
 * Boot-time ensure-pilot-seed can fail or race; after PR #27 we degrade and
 * still serve. That left live /tmp DBs with zero tables (P2021 on Farm).
 * Every request path that needs Prisma must call ensureDbSchema() first.
 *
 * Uses the same plain file:/tmp/herd2home.db as db-env / Prisma.
 * Prefers node:sqlite + scripts/schema.sql; falls back to Prisma DDL.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { isHostedOrProduction } from "@/lib/db-env";

export type EnsureSchemaResult = {
  ok: boolean;
  /** Non-sensitive machine reason for signup redirects / logs. */
  reason: string;
  via?: "cache" | "node-sqlite" | "prisma-ddl" | "already";
};

const REQUIRED_TABLES = ["User", "Farm", "FarmMembership", "Session"] as const;

/** Minimal auth schema if scripts/schema.sql is missing from the pack. */
const MINIMAL_AUTH_SQL = `
CREATE TABLE IF NOT EXISTS "User" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");
CREATE TABLE IF NOT EXISTS "Session" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "token" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "expiresAt" DATETIME NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "Session_token_key" ON "Session"("token");
CREATE TABLE IF NOT EXISTS "Farm" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "county" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'IN',
  "pickupAddress" TEXT,
  "tagline" TEXT,
  "about" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "Farm_slug_key" ON "Farm"("slug");
CREATE TABLE IF NOT EXISTS "FarmMembership" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "farmId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'owner',
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FarmMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FarmMembership_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FarmMembership_userId_farmId_key" ON "FarmMembership"("userId", "farmId");
`;

type GlobalSchema = {
  h2hSchemaPromise?: Promise<EnsureSchemaResult>;
  h2hSchemaResult?: EnsureSchemaResult;
};

const g = globalThis as unknown as GlobalSchema;

function hostedDbFile(): string {
  if (isHostedOrProduction()) return "/tmp/herd2home.db";
  const raw = (process.env.DATABASE_URL || "file:./dev.db").replace(/^file:/, "").split("?")[0];
  if (raw.startsWith("/")) return raw;
  return path.resolve(process.cwd(), "prisma", raw.replace(/^\.\//, ""));
}

function schemaSqlPath(): string {
  return path.join(process.cwd(), "scripts", "schema.sql");
}

function loadSchemaSql(): { sql: string; source: "file" | "minimal" } {
  const filePath = schemaSqlPath();
  if (existsSync(filePath)) {
    return { sql: readFileSync(filePath, "utf8"), source: "file" };
  }
  return { sql: MINIMAL_AUTH_SQL, source: "minimal" };
}

function splitSqlStatements(sql: string): string[] {
  return sql
    .split(";")
    .map((s) =>
      s
        .split("\n")
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter((s) => s.length > 0 && s.toUpperCase() !== "BEGIN" && s.toUpperCase() !== "COMMIT");
}

function tablesPresent(db: { prepare: (sql: string) => { all: (...args: unknown[]) => unknown[]; get: (...args: unknown[]) => unknown } }): string[] {
  const present: string[] = [];
  for (const name of REQUIRED_TABLES) {
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
    if (row) present.push(name);
  }
  return present;
}

function applyWithNodeSqlite(dbFile: string, sql: string): EnsureSchemaResult {
  try {
    // Resolve from cwd so Next bundling does not break createRequire(import.meta.url).
    const require = createRequire(path.join(process.cwd(), "package.json"));
    const { DatabaseSync } = require("node:sqlite") as {
      DatabaseSync: new (path: string) => {
        exec: (sql: string) => void;
        prepare: (sql: string) => { all: (...args: unknown[]) => unknown[]; get: (...args: unknown[]) => unknown };
        close: () => void;
      };
    };
    const dir = path.dirname(dbFile);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(dbFile);
    try {
      db.exec("PRAGMA foreign_keys = ON;");
      try {
        db.exec("PRAGMA journal_mode = DELETE;");
      } catch {
        // best-effort
      }
      const before = tablesPresent(db);
      if (REQUIRED_TABLES.every((t) => before.includes(t))) {
        return { ok: true, reason: "schema_ok", via: "already" };
      }
      db.exec(sql);
      const after = tablesPresent(db);
      const missing = REQUIRED_TABLES.filter((t) => !after.includes(t));
      if (missing.length) {
        return { ok: false, reason: `schema_missing_${missing[0].toLowerCase()}`, via: "node-sqlite" };
      }
      return { ok: true, reason: "schema_applied", via: "node-sqlite" };
    } finally {
      db.close();
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[ensure-schema] node:sqlite failed", message.slice(0, 300));
    if (message.includes("ExperimentalWarning") || message.includes("experimental")) {
      return { ok: false, reason: "schema_sqlite_experimental", via: "node-sqlite" };
    }
    if (message.includes("Cannot find module") || message.includes("node:sqlite")) {
      return { ok: false, reason: "schema_sqlite_unavailable", via: "node-sqlite" };
    }
    return { ok: false, reason: "schema_sqlite_apply_failed", via: "node-sqlite" };
  }
}

async function applyWithPrismaDdl(sql: string): Promise<EnsureSchemaResult> {
  try {
    // Dynamic import avoids circular init with prisma.ts
    const { PrismaClient } = await import("@prisma/client");
    const client = new PrismaClient({ log: ["error"] });
    try {
      const statements = splitSqlStatements(sql);
      for (const statement of statements) {
        try {
          await client.$executeRawUnsafe(statement);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          // IF NOT EXISTS should avoid most conflicts; ignore duplicate-object noise.
          if (
            message.includes("already exists") ||
            message.includes("duplicate") ||
            /SQLITE_ERROR:\s*index .+ already exists/i.test(message)
          ) {
            continue;
          }
          // Keep going through unrelated statements; verify tables at end.
          console.error("[ensure-schema] ddl statement failed", message.slice(0, 200));
        }
      }
      const missing: string[] = [];
      for (const name of REQUIRED_TABLES) {
        const rows = await client.$queryRawUnsafe<Array<{ name: string }>>(
          `SELECT name FROM sqlite_master WHERE type='table' AND name=?`,
          name,
        );
        if (!rows.length) missing.push(name);
      }
      if (missing.length) {
        return {
          ok: false,
          reason: `schema_missing_${missing[0].toLowerCase()}`,
          via: "prisma-ddl",
        };
      }
      return { ok: true, reason: "schema_applied", via: "prisma-ddl" };
    } finally {
      await client.$disconnect().catch(() => undefined);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[ensure-schema] prisma ddl failed", message.slice(0, 300));
    return { ok: false, reason: "schema_prisma_apply_failed", via: "prisma-ddl" };
  }
}

async function runEnsureOnce(): Promise<EnsureSchemaResult> {
  const dbFile = hostedDbFile();
  console.log("[ensure-schema] ensuring", dbFile, "cwd=", process.cwd());

  const { sql, source } = loadSchemaSql();
  if (source === "minimal") {
    console.warn("[ensure-schema] scripts/schema.sql missing — using minimal auth DDL");
  }

  const sqliteResult = applyWithNodeSqlite(dbFile, sql);
  if (sqliteResult.ok) {
    try {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(
        "/tmp/herd2home-db-ready.json",
        JSON.stringify(
          {
            ok: true,
            at: new Date().toISOString(),
            dbFile,
            detail: sqliteResult.reason,
            via: sqliteResult.via,
          },
          null,
          2,
        ),
      );
    } catch {
      // ready file is optional
    }
    return sqliteResult;
  }

  // Fallback when node:sqlite is unavailable in the Next worker.
  const prismaResult = await applyWithPrismaDdl(sql);
  if (prismaResult.ok) {
    try {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(
        "/tmp/herd2home-db-ready.json",
        JSON.stringify(
          {
            ok: true,
            at: new Date().toISOString(),
            dbFile,
            detail: prismaResult.reason,
            via: prismaResult.via,
            sqliteFallback: sqliteResult.reason,
          },
          null,
          2,
        ),
      );
    } catch {
      // optional
    }
    return prismaResult;
  }

  return {
    ok: false,
    reason: sqliteResult.reason !== "schema_sqlite_unavailable"
      ? sqliteResult.reason
      : prismaResult.reason,
    via: prismaResult.via,
  };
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
          // Allow retry on next request after a failure (cold race / empty /tmp).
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
