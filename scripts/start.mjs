import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

if (process.env.CURSOR_APP_ID || process.env.NODE_ENV === "production") {
  process.env.DATABASE_URL = "file:/tmp/herd2home.db";
} else if (!process.env.DATABASE_URL?.trim()) {
  process.env.DATABASE_URL = "file:./dev.db";
}

const ensure = spawnSync(process.execPath, [path.join(projectRoot, "scripts/ensure-pilot-seed.mjs")], {
  stdio: "inherit",
  env: process.env,
  cwd: projectRoot,
});
if (ensure.status !== 0) {
  console.error("[start] ensure-pilot-seed failed; refusing to start without a database");
  process.exit(ensure.status ?? 1);
}

// Invoke Next via node entrypoint — avoid pnpm shell shims that need `node` on PATH.
const nextCli = path.join(projectRoot, "node_modules", "next", "dist", "bin", "next");
const port = process.env.PORT?.trim() || "3000";
const child = spawn(process.execPath, [nextCli, "start", "--hostname", "0.0.0.0", "--port", port], {
  stdio: "inherit",
  env: process.env,
  cwd: projectRoot,
});

const forward = (signal) => {
  if (!child.killed) child.kill(signal);
};
process.on("SIGTERM", () => forward("SIGTERM"));
process.on("SIGINT", () => forward("SIGINT"));

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
