/**
 * Hosted-like login: POST /api/auth/login with x-forwarded-host/proto,
 * follow Location with cookies, expect /dashboard (not bounce to /login).
 *
 * Requires a running server on PORT (default 3040) with a known user.
 * Creates the user via Prisma if missing.
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = process.env.PORT?.trim() || "3040";
const base = `http://127.0.0.1:${port}`;
const publicHost = "herd-2-home.apps.grok.bot";
const email = `proxy-login-${Date.now()}@herd2home.test`;
const password = "proxy-login-password-ok";

function assert(cond, msg) {
  if (!cond) {
    console.error("[test-proxy-login-redirect] FAIL:", msg);
    process.exit(1);
  }
}

// Ensure schema + user (Postgres — never /tmp SQLite)
process.env.CURSOR_APP_ID = process.env.CURSOR_APP_ID || "proxy-login-test";
process.env.NODE_ENV = "production";
process.env.DATABASE_URL =
  process.env.H2H_TEST_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim() || "";
assert(process.env.DATABASE_URL, "Set H2H_TEST_DATABASE_URL or DATABASE_URL for tests");
assert(
  !process.env.DATABASE_URL.startsWith("file:"),
  "DATABASE_URL must be Postgres",
);
const ensure = spawnSync(
  process.execPath,
  [path.join(projectRoot, "scripts/ensure-pilot-seed.mjs")],
  { cwd: projectRoot, env: process.env, stdio: "inherit" },
);
assert(ensure.status === 0, "ensure-pilot-seed failed");

const { PrismaClient } = require("@prisma/client");
const { hashSync } = require("bcryptjs");
const prisma = new PrismaClient();
const farm = await prisma.farm.create({
  data: {
    name: "Proxy Login Farm",
    slug: `proxy-login-${Date.now().toString(36)}`,
    city: "Test",
    county: "Test",
    state: "IN",
    tagline: "proxy",
    about: "proxy",
  },
});
const user = await prisma.user.create({
  data: {
    email,
    name: "Proxy Login",
    passwordHash: hashSync(password, 10),
  },
});
await prisma.farmMembership.create({
  data: { userId: user.id, farmId: farm.id, role: "owner" },
});
await prisma.$disconnect();

const child = spawn(
  process.execPath,
  [path.join(projectRoot, "scripts/start.mjs")],
  {
    cwd: projectRoot,
    env: {
      ...process.env,
      PORT: port,
      CURSOR_APP_ID: "proxy-login-test",
      NODE_ENV: "production",
      DATABASE_URL: process.env.DATABASE_URL,
      PILOT_PASSWORD: "test-pilot-password-ok",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);

let ready = false;
for (let i = 0; i < 40; i++) {
  try {
    const res = await fetch(`${base}/login`);
    if (res.status === 200) {
      ready = true;
      break;
    }
  } catch {
    // retry
  }
  await sleep(250);
}
assert(ready, "server did not become ready");

const loginRes = await fetch(`${base}/api/auth/login`, {
  method: "POST",
  redirect: "manual",
  headers: {
    "content-type": "application/x-www-form-urlencoded",
    origin: `https://${publicHost}`,
    referer: `https://${publicHost}/login`,
    host: publicHost,
    "x-forwarded-host": publicHost,
    "x-forwarded-proto": "https",
  },
  body: new URLSearchParams({ email, password }).toString(),
});

const location = loginRes.headers.get("location") || "";
const setCookie = loginRes.headers.getSetCookie?.() || [];
console.log("[test-proxy-login-redirect] status", loginRes.status);
console.log("[test-proxy-login-redirect] location", location);
console.log("[test-proxy-login-redirect] set-cookie count", setCookie.length);

assert(loginRes.status === 303, `expected 303 got ${loginRes.status}`);
assert(location === "/dashboard" || location.endsWith("/dashboard"), `expected /dashboard location, got ${location}`);
assert(!location.includes("/login"), "must not redirect to login");
// Relative Location is required behind the apps proxy so the session cookie
// host matches the browser origin. Absolute public URLs are accepted only as
// a fallback if they stay on the same public host.
assert(
  location.startsWith("/") || location.startsWith(`https://${publicHost}/`),
  `location should be relative or same public host: ${location}`,
);
assert(
  !location.startsWith("http://"),
  `must not redirect to plain http: ${location}`,
);

const sessionCookie = setCookie.find((c) => c.startsWith("h2h_session="));
assert(sessionCookie, "missing h2h_session Set-Cookie");
assert(/Path=\//i.test(sessionCookie), "session cookie Path=/");
assert(/HttpOnly/i.test(sessionCookie), "session cookie HttpOnly");
assert(/SameSite=Lax/i.test(sessionCookie) || /SameSite=lax/i.test(sessionCookie), "SameSite=Lax");
// HTTPS Origin / forwarded proto → Secure (unless Origin is http)
assert(/Secure/i.test(sessionCookie), "Secure cookie for https Origin");

const cookieHeader = setCookie.map((c) => c.split(";")[0]).join("; ");
const dashRes = await fetch(`${base}/dashboard`, {
  headers: {
    cookie: cookieHeader,
    host: publicHost,
    "x-forwarded-host": publicHost,
    "x-forwarded-proto": "https",
  },
  redirect: "manual",
});
console.log("[test-proxy-login-redirect] dashboard", dashRes.status, dashRes.headers.get("location"));
assert(
  dashRes.status === 200 || dashRes.status === 307 || dashRes.status === 303,
  `dashboard unexpected ${dashRes.status}`,
);
const dashLoc = dashRes.headers.get("location") || "";
assert(!dashLoc.includes("/login"), "dashboard must not bounce to login");

child.kill("SIGTERM");
console.log("[test-proxy-login-redirect] PASS");
process.exit(0);
