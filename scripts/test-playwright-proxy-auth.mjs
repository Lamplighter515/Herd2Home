/**
 * Headless browser login/signup behind a proxy that sets x-forwarded-host/proto.
 * Asserts the URL ends at /dashboard after form submit.
 */
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appPort = process.env.APP_PORT?.trim() || "3040";
const proxyPort = process.env.PROXY_PORT?.trim() || "3050";
const publicHost = "herd-2-home.apps.grok.bot";
const stamp = Date.now().toString(36);
const email = `pw-auth-${stamp}@herd2home.test`;
const password = "playwright-password-ok";

function assert(cond, msg) {
  if (!cond) {
    console.error("[test-playwright-proxy-auth] FAIL:", msg);
    process.exit(1);
  }
}

function startForwardProxy(targetPort, listenPort) {
  const server = http.createServer((req, res) => {
    const headers = { ...req.headers };
    headers.host = `127.0.0.1:${targetPort}`;
    headers["x-forwarded-host"] = publicHost;
    // Match the browser's actual scheme (HTTP) so Secure cookies are not set —
    // mirrors cookieSecureForRequest reading Origin http://…
    headers["x-forwarded-proto"] = "http";
    headers["x-forwarded-for"] = "127.0.0.1";

    const upstream = http.request(
      {
        hostname: "127.0.0.1",
        port: targetPort,
        path: req.url,
        method: req.method,
        headers,
      },
      (up) => {
        res.writeHead(up.statusCode || 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on("error", (err) => {
      res.writeHead(502);
      res.end(String(err));
    });
    req.pipe(upstream);
  });
  return new Promise((resolve) => {
    server.listen(Number(listenPort), "127.0.0.1", () => resolve(server));
  });
}

process.env.CURSOR_APP_ID = process.env.CURSOR_APP_ID || "playwright-proxy-auth";
process.env.NODE_ENV = "production";
process.env.DATABASE_URL =
  process.env.H2H_TEST_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim() || "";
assert(process.env.DATABASE_URL, "Set H2H_TEST_DATABASE_URL or DATABASE_URL for tests");
assert(!process.env.DATABASE_URL.startsWith("file:"), "DATABASE_URL must be Postgres");

const ensure = spawnSync(
  process.execPath,
  [path.join(projectRoot, "scripts/ensure-pilot-seed.mjs")],
  { cwd: projectRoot, env: process.env, stdio: "inherit" },
);
assert(ensure.status === 0, "ensure-pilot-seed failed");

const child = spawn(
  process.execPath,
  [path.join(projectRoot, "scripts/start.mjs")],
  {
    cwd: projectRoot,
    env: {
      ...process.env,
      PORT: appPort,
      CURSOR_APP_ID: "playwright-proxy-auth",
      NODE_ENV: "production",
      DATABASE_URL: process.env.DATABASE_URL,
      PILOT_PASSWORD: "test-pilot-password-ok",
      COOKIE_SECURE: "false",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);

let ready = false;
for (let i = 0; i < 60; i++) {
  try {
    const res = await fetch(`http://127.0.0.1:${appPort}/login`);
    if (res.status === 200) {
      ready = true;
      break;
    }
  } catch {
    // retry
  }
  await sleep(250);
}
assert(ready, "app server did not become ready");

const proxy = await startForwardProxy(appPort, proxyPort);
const base = `http://127.0.0.1:${proxyPort}`;

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();

try {
  // --- Missing account shows a clear message ---
  await page.goto(`${base}/login`, { waitUntil: "networkidle" });
  const formAction = await page.getAttribute("form", "action");
  assert(formAction === "/api/auth/login", `expected form action /api/auth/login got ${formAction}`);
  const formMethod = await page.getAttribute("form", "method");
  assert(String(formMethod).toLowerCase() === "post", `expected method post got ${formMethod}`);

  await page.fill("#email", `missing-${stamp}@herd2home.test`);
  await page.fill("#password", "not-a-real-password");
  await Promise.all([
    page.waitForURL(/\/login\?error=missing/, { timeout: 15000 }),
    page.click('button[type="submit"]'),
  ]);
  const missingText = await page.locator("p[role='alert']").innerText();
  assert(/no account found/i.test(missingText), `expected no-account message, got: ${missingText}`);
  console.log("[test-playwright-proxy-auth] missing-account message OK");

  // --- Signup lands on /dashboard ---
  await page.goto(`${base}/signup`, { waitUntil: "networkidle" });
  const signupAction = await page.getAttribute("form", "action");
  assert(signupAction === "/api/auth/signup", `signup action ${signupAction}`);

  await page.fill("#name", "Playwright Farmer");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.fill("#farmName", `Playwright Farm ${stamp}`);
  await page.fill("#city", "Testville");
  await page.fill("#county", "Test");
  // state may already default to IN
  await Promise.all([
    page.waitForURL(/\/dashboard/, { timeout: 20000 }),
    page.click('button[type="submit"]'),
  ]);
  assert(page.url().includes("/dashboard"), `signup URL ${page.url()}`);
  console.log("[test-playwright-proxy-auth] signup → dashboard OK", page.url());

  // --- Fresh session then login again (avoid Server Action logout behind proxy) ---
  await context.clearCookies();
  await page.goto(`${base}/login`, { waitUntil: "networkidle" });
  await page.fill("#email", email);
  await page.fill("#password", password);
  await Promise.all([
    page.waitForURL(/\/dashboard/, { timeout: 20000 }),
    page.click('button[type="submit"]'),
  ]);
  assert(page.url().includes("/dashboard"), `login URL ${page.url()}`);
  console.log("[test-playwright-proxy-auth] login → dashboard OK", page.url());

  console.log("[test-playwright-proxy-auth] PASS");
} finally {
  await browser.close();
  proxy.close();
  child.kill("SIGTERM");
}
