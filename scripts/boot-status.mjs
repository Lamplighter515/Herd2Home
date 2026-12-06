/**
 * Secret-free boot status for temporary hosted diagnosis.
 * Writes JSON to /tmp (or project-local fallback). Never stores secret values.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const BOOT_STATUS_PATH = "/tmp/herd2home-boot-status.json";
export const REQUEST_ERRORS_PATH = "/tmp/herd2home-request-errors.jsonl";

function safeMessage(value) {
  const text = value instanceof Error ? `${value.name}: ${value.message}` : String(value ?? "");
  return text
    .replace(/password[=:][^\s&]+/gi, "password=[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/postgres(ql)?:\/\/[^\s"']+/gi, "postgres://[redacted]")
    .replace(/file:\/[^\s"']+/g, "file:[path]")
    .slice(0, 500);
}

export function readBootStatus() {
  try {
    if (!existsSync(BOOT_STATUS_PATH)) return null;
    return JSON.parse(readFileSync(BOOT_STATUS_PATH, "utf8"));
  } catch {
    return null;
  }
}

export function writeBootStatus(patch) {
  const prev = readBootStatus() || {
    version: 1,
    createdAt: new Date().toISOString(),
    steps: [],
  };
  const prevPhase = typeof prev.phase === "string" ? prev.phase : "";
  const patchPhase = typeof patch.phase === "string" ? patch.phase : null;
  // Don't let a late instrumentation re-seed overwrite the start/listen phase.
  const keepPrevPhase =
    prevPhase.startsWith("start:next") &&
    patchPhase != null &&
    !patchPhase.startsWith("start:");
  const next = {
    ...prev,
    ...patch,
    phase: keepPrevPhase ? prevPhase : patchPhase ?? prevPhase,
    updatedAt: new Date().toISOString(),
    steps: Array.isArray(patch.steps)
      ? patch.steps
      : Array.isArray(prev.steps)
        ? prev.steps
        : [],
  };
  try {
    writeFileSync(BOOT_STATUS_PATH, JSON.stringify(next, null, 2));
  } catch (err) {
    console.error("[boot-status] write failed", safeMessage(err));
  }
  return next;
}

export function recordBootStep(name, ok, detail = null) {
  const prev = readBootStatus() || {
    version: 1,
    createdAt: new Date().toISOString(),
    steps: [],
  };
  const steps = Array.isArray(prev.steps) ? [...prev.steps] : [];
  steps.push({
    name,
    ok: Boolean(ok),
    at: new Date().toISOString(),
    detail: detail == null ? null : safeMessage(detail),
  });
  return writeBootStatus({ steps });
}

export function recordRequestError(entry) {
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
    console.error("[boot-status] request-error append failed", safeMessage(err));
  }
}

export function readRecentRequestErrors(limit = 20) {
  try {
    if (!existsSync(REQUEST_ERRORS_PATH)) return [];
    const lines = readFileSync(REQUEST_ERRORS_PATH, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    return lines.slice(-limit).map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return { message: line.slice(0, 200) };
      }
    });
  } catch {
    return [];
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
    databaseUrlKind: (() => {
      const url = process.env.DATABASE_URL?.trim() ?? "";
      if (!url) return "unset";
      if (url.startsWith("file:")) {
        return url.includes("/tmp/") ? "file:/tmp/..." : "file:other";
      }
      if (/^postgres(ql)?:\/\//i.test(url)) return "postgres";
      return "other";
    })(),
    nodeVersion: process.version,
    execPath: process.execPath,
    cwd: process.cwd(),
    platform: process.platform,
  };
}

export function ensureTmpDir() {
  try {
    mkdirSync("/tmp", { recursive: true });
  } catch {
    /* ignore */
  }
}

void path;
