import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { envFlags, ensureTmpDir, recordBootStep, writeBootStatus } from "./boot-status.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

ensureTmpDir();
writeBootStatus({
  phase: "start:entered",
  ok: null,
  env: envFlags(),
  steps: [],
});
recordBootStep("start:entered", true, `node ${process.version}`);

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
if (!databaseUrl) {
  console.error(
    "[start] DATABASE_URL unset — hosted Cursor apps need cursor-app.json database:postgres so the platform injects it",
  );
  recordBootStep("start:database-url", false, "unset");
} else if (databaseUrl.startsWith("file:")) {
  console.error("[start] refusing file: DATABASE_URL — Postgres required");
  recordBootStep("start:database-url", false, "file: refused");
  // Clear so ensure fails soft rather than opening SQLite.
  delete process.env.DATABASE_URL;
} else {
  recordBootStep("start:database-url", true, envFlags().databaseUrlKind);
}

const ensureEnv = {
  ...process.env,
  // start.mjs is the primary ensure — wait for the lock rather than skip.
  H2H_ENSURE_IF_LOCKED: "wait",
};
const ensure = spawnSync(process.execPath, [path.join(projectRoot, "scripts/ensure-pilot-seed.mjs")], {
  stdio: "inherit",
  env: ensureEnv,
  cwd: projectRoot,
});
if (ensure.status !== 0) {
  // Degrade: still serve Next. Public routes tolerate a missing/empty DB.
  console.error(
    "[start] ensure-pilot-seed failed; starting Next anyway so public pages stay up",
    `exit=${ensure.status ?? "null"}`,
  );
  recordBootStep("start:ensure-pilot-seed", false, `exit=${ensure.status ?? "null"}; continuing`);
  writeBootStatus({ phase: "start:ensure-degraded", ok: false });
} else {
  recordBootStep("start:ensure-pilot-seed", true);
}

const readyPath = "/tmp/herd2home-db-ready.json";
let readyOk = false;
try {
  if (existsSync(readyPath)) {
    const ready = JSON.parse(readFileSync(readyPath, "utf8"));
    readyOk = Boolean(ready?.ok);
  }
} catch (err) {
  console.error("[start] could not read db ready file", err);
}
recordBootStep(
  "start:db-ready",
  readyOk,
  readyOk ? "ready ok" : "ready missing/false — serving degraded",
);
if (!readyOk) {
  console.warn(
    "[start] database ready marker missing/false; serving anyway (shop/home degrade without DB)",
  );
}

const nextCli = path.join(projectRoot, "node_modules", "next", "dist", "bin", "next");
const port = process.env.PORT?.trim() || "3000";
const nextBuildId = path.join(projectRoot, ".next", "BUILD_ID");
recordBootStep("start:next-cli", existsSync(nextCli), existsSync(nextCli) ? "next cli present" : "next cli missing");
recordBootStep(
  "start:next-build",
  existsSync(nextBuildId),
  existsSync(nextBuildId) ? "BUILD_ID present" : "BUILD_ID missing",
);

if (!existsSync(nextCli)) {
  console.error("[start] next cli missing — cannot serve");
  writeBootStatus({ phase: "start:failed-no-next", ok: false });
  process.exit(1);
}

writeBootStatus({
  phase: "start:spawning-next",
  ok: true,
  dbReady: readyOk,
  listen: { host: "0.0.0.0", port },
  env: envFlags(),
});
console.log(`[start] spawning next start --hostname 0.0.0.0 --port ${port}`);

const child = spawn(process.execPath, [nextCli, "start", "--hostname", "0.0.0.0", "--port", port], {
  stdio: "inherit",
  env: process.env,
  cwd: projectRoot,
});

recordBootStep("start:next-spawned", true, `pid=${child.pid ?? "unknown"}`);
writeBootStatus({
  phase: "start:next-spawned",
  ok: true,
  dbReady: readyOk,
  listen: { host: "0.0.0.0", port },
  nextPid: child.pid ?? null,
});

const forward = (signal) => {
  if (!child.killed) child.kill(signal);
};
process.on("SIGTERM", () => forward("SIGTERM"));
process.on("SIGINT", () => forward("SIGINT"));

child.on("exit", (code, signal) => {
  recordBootStep("start:next-exit", false, `code=${code ?? "null"} signal=${signal ?? "null"}`);
  writeBootStatus({
    phase: "start:next-exited",
    ok: false,
    nextExitCode: code ?? null,
    nextExitSignal: signal ?? null,
  });
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
