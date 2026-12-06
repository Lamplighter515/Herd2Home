import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { databaseUrlKind } from "@/lib/db-env";

export const BOOT_STATUS_PATH = "/tmp/herd2home-boot-status.json";
export const REQUEST_ERRORS_PATH = "/tmp/herd2home-request-errors.jsonl";

function safeMessage(value: unknown): string {
  const text = value instanceof Error ? `${value.name}: ${value.message}` : String(value ?? "");
  return text
    .replace(/password[=:][^\s&]+/gi, "password=[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/postgres(ql)?:\/\/[^\s"']+/gi, "postgres://[redacted]")
    .replace(/file:\/[^\s"']+/g, "file:[path]")
    .slice(0, 500);
}

export function readBootStatus(): Record<string, unknown> | null {
  try {
    if (!existsSync(BOOT_STATUS_PATH)) return null;
    return JSON.parse(readFileSync(BOOT_STATUS_PATH, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function readRecentRequestErrors(limit = 20): Record<string, unknown>[] {
  try {
    if (!existsSync(REQUEST_ERRORS_PATH)) return [];
    const lines = readFileSync(REQUEST_ERRORS_PATH, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    return lines.slice(-limit).map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>;
      } catch {
        return { message: line.slice(0, 200) };
      }
    });
  } catch {
    return [];
  }
}

export function recordRequestError(entry: {
  digest?: string | null;
  message?: unknown;
  path?: string | null;
  method?: string | null;
  routePath?: string | null;
  routeType?: string | null;
  renderSource?: string | null;
}) {
  const line = JSON.stringify({
    at: new Date().toISOString(),
    digest: entry.digest ?? null,
    message: safeMessage(entry.message ?? ""),
    path: entry.path ?? null,
    method: entry.method ?? null,
    routePath: entry.routePath ?? null,
    routeType: entry.routeType ?? null,
    renderSource: entry.renderSource ?? null,
  });
  try {
    appendFileSync(REQUEST_ERRORS_PATH, `${line}\n`);
  } catch (err) {
    console.error("[boot-diag] request-error append failed", safeMessage(err));
  }
}

export function envFlags() {
  return {
    NODE_ENV: process.env.NODE_ENV || null,
    hasCursorAppId: Boolean(process.env.CURSOR_APP_ID),
    hasPilotPassword: Boolean(process.env.PILOT_PASSWORD?.trim()),
    hasHealthcheckToken: Boolean(process.env.HEALTHCHECK_TOKEN?.trim()),
    hasTwilioSid: Boolean(process.env.TWILIO_ACCOUNT_SID?.trim()),
    hasTwilioToken: Boolean(process.env.TWILIO_AUTH_TOKEN?.trim()),
    hasTwilioFrom: Boolean(process.env.TWILIO_FROM_NUMBER?.trim()),
    port: process.env.PORT?.trim() || null,
    hostnameHint: "start.mjs binds 0.0.0.0",
    databaseUrlKind: databaseUrlKind(),
    nodeVersion: process.version,
    cwd: process.cwd(),
    platform: process.platform,
  };
}

export async function collectLiveChecks() {
  const checks: Record<string, unknown> = {
    migrationsDirExists: existsSync("migrations"),
    initMigrationExists: existsSync("migrations/001_init.sql"),
    nextBuildIdExists: existsSync(".next/BUILD_ID"),
    startScriptExists: existsSync("scripts/start.mjs"),
    migrateScriptExists: existsSync("scripts/migrate.mjs"),
    cursorAppJsonExists: existsSync("cursor-app.json"),
    databaseUrlKind: databaseUrlKind(),
  };

  try {
    const { prisma } = await import("@/lib/prisma");
    await prisma.$queryRaw`SELECT 1`;
    checks.prismaSelect1 = true;
    const required = ["User", "Farm", "FarmMembership", "Session"] as const;
    const present: string[] = [];
    const missing: string[] = [];
    for (const name of required) {
      const rows = await prisma.$queryRawUnsafe<Array<{ table_name: string }>>(
        `select table_name from information_schema.tables
         where table_schema = 'public' and table_name = $1`,
        name,
      );
      if (rows.length > 0) present.push(name);
      else missing.push(name);
    }
    checks.requiredTablesPresent = present;
    checks.requiredTablesMissing = missing;
    checks.farmTablePresent = present.includes("Farm");
    checks.userTablePresent = present.includes("User");
    checks.prismaFarmCount = await prisma.farm.count();
    checks.dbReadyFile = existsSync("/tmp/herd2home-db-ready.json");
  } catch (err) {
    checks.prismaSelect1 = false;
    checks.prismaError = safeMessage(err);
  }

  return checks;
}
