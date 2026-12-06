/**
 * Apply additive SQL migrations from migrations/*.sql when DATABASE_URL is set.
 * Skips cleanly when unset (local builds without a database still pass).
 * Never logs the connection string.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(projectRoot, "migrations");

const url = process.env.DATABASE_URL?.trim() ?? "";
const files = (await readdir(migrationsDir).catch(() => []))
  .filter((f) => f.endsWith(".sql"))
  .sort();

if (url === "" || files.length === 0) {
  console.log("migrate: nothing to do");
  process.exit(0);
}

if (url.startsWith("file:")) {
  console.error("migrate: refusing SQLite file: URL — Postgres required");
  process.exit(1);
}

function clientConfig(connectionString) {
  const config = {
    connectionString: process.env.DATABASE_URL_UNPOOLED?.trim() || connectionString,
    connectionTimeoutMillis: 10_000,
  };
  const hasSslMode = /[?&]sslmode=/i.test(connectionString);
  if (!hasSslMode && (process.env.CURSOR_APP_ID || process.env.PGSSLMODE === "require")) {
    config.ssl = { rejectUnauthorized: false };
  }
  return config;
}

function classify(err) {
  const code = err && typeof err === "object" && "code" in err ? String(err.code) : "";
  const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  if (code === "ECONNREFUSED") return "db_conn_refused";
  if (code === "ENOTFOUND") return "db_host_not_found";
  if (message.includes("ssl") || message.includes("tls")) return "db_ssl_required";
  if (code === "57P03") return "db_starting";
  return code ? `db_error:${code}` : "db_error";
}

const maxAttempts = 3;
let lastErr = null;
for (let attempt = 1; attempt <= maxAttempts; attempt++) {
  const client = new pg.Client(clientConfig(url));
  try {
    await client.connect();
    try {
      await client.query("set lock_timeout = '60s'");
      await client.query("select pg_advisory_lock(7272741)");
      await client.query(
        "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
      );
      const done = new Set(
        (await client.query("select name from schema_migrations")).rows.map((r) => r.name),
      );
      for (const file of files.filter((f) => !done.has(f))) {
        await client.query("begin");
        try {
          await client.query(await readFile(path.join(migrationsDir, file), "utf8"));
          await client.query("insert into schema_migrations (name) values ($1)", [file]);
          await client.query("commit");
          console.log(`migrate: applied ${file}`);
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      }
      if (files.every((f) => done.has(f))) {
        console.log("migrate: already up to date");
      }
    } finally {
      await client.end().catch(() => undefined);
    }
    process.exit(0);
  } catch (error) {
    lastErr = error;
    const reason = classify(error);
    console.error(`migrate: attempt ${attempt}/${maxAttempts} failed:`, reason);
    try {
      await client.end();
    } catch {
      // ignore
    }
    if (attempt < maxAttempts && (reason === "db_conn_refused" || reason === "db_starting" || reason === "db_ssl_required" || reason.startsWith("db_error"))) {
      await new Promise((r) => setTimeout(r, 500 * attempt));
      continue;
    }
    break;
  }
}

console.error("migrate: failed", classify(lastErr));
process.exit(1);
