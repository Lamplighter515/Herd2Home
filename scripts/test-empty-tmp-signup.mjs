/**
 * Boots schema from an empty /tmp SQLite file, then runs the signup write path.
 * Mimics hosted Cursor (CURSOR_APP_ID + production) without starting Next.
 *
 * Exit 0 only when User/Farm/FarmMembership/Session exist and signup creates all three.
 */
import { spawnSync } from "node:child_process";
import { existsSync, unlinkSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbFile = "/tmp/herd2home.db";
const readyPath = "/tmp/herd2home-db-ready.json";
const ensureScript = path.join(projectRoot, "scripts/ensure-pilot-seed.mjs");

function wipeTmpDb() {
  for (const p of [
    dbFile,
    `${dbFile}-wal`,
    `${dbFile}-shm`,
    `${dbFile}-journal`,
    readyPath,
    "/tmp/herd2home-db.lock",
  ]) {
    try {
      if (existsSync(p)) unlinkSync(p);
    } catch (err) {
      console.error("[test-empty-tmp-signup] wipe failed", p, err);
      process.exit(1);
    }
  }
}

function assert(cond, msg) {
  if (!cond) {
    console.error("[test-empty-tmp-signup] FAIL:", msg);
    process.exit(1);
  }
}

console.log("[test-empty-tmp-signup] wiping /tmp herd2home db");
wipeTmpDb();
assert(!existsSync(dbFile), "db file still present after wipe");

const ensureEnv = {
  ...process.env,
  CURSOR_APP_ID: process.env.CURSOR_APP_ID || "test-empty-tmp-signup",
  NODE_ENV: "production",
  DATABASE_URL: "file:/tmp/herd2home.db",
  PILOT_PASSWORD: process.env.PILOT_PASSWORD || "test-pilot-password-ok",
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --experimental-sqlite`.trim(),
};

console.log("[test-empty-tmp-signup] running ensure-pilot-seed on empty /tmp");
const ensure = spawnSync(process.execPath, [ensureScript], {
  stdio: "inherit",
  env: ensureEnv,
  cwd: projectRoot,
});
assert(ensure.status === 0, `ensure-pilot-seed exited ${ensure.status}`);
assert(existsSync(dbFile), "db file missing after ensure");
assert(existsSync(readyPath), "ready file missing after ensure");

const ready = JSON.parse(readFileSync(readyPath, "utf8"));
assert(ready.ok === true, `ready.ok=${ready.ok} detail=${ready.detail}`);
assert(ready.dbFile === dbFile, `ready.dbFile=${ready.dbFile}`);

const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(dbFile, { readOnly: true });
try {
  for (const table of ["User", "Farm", "FarmMembership", "Session"]) {
    const row = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
      .get(table);
    assert(row, `missing table ${table} after ensure`);
  }
} finally {
  db.close();
}

process.env.DATABASE_URL = "file:/tmp/herd2home.db";
process.env.CURSOR_APP_ID = ensureEnv.CURSOR_APP_ID;
process.env.NODE_ENV = "production";

const { PrismaClient } = require("@prisma/client");
const { createHash, randomBytes } = require("node:crypto");
const prisma = new PrismaClient();

const email = `empty-tmp-${Date.now()}@herd2home.test`;
const slug = `empty-tmp-${randomBytes(3).toString("hex")}`;

try {
  // Signup path: Farm → User → FarmMembership (same order as register-farm).
  const farm = await prisma.farm.create({
    data: {
      name: "Empty Tmp Signup Farm",
      slug,
      city: "Testville",
      county: "Test",
      state: "IN",
      tagline: "empty-tmp signup",
      about: "created by test-empty-tmp-signup",
    },
  });
  const passwordHash = createHash("sha256").update("signup-test-password").digest("hex");
  const user = await prisma.user.create({
    data: {
      email,
      name: "Empty Tmp Farmer",
      passwordHash,
    },
  });
  const membership = await prisma.farmMembership.create({
    data: {
      userId: user.id,
      farmId: farm.id,
      role: "owner",
    },
  });
  assert(user.id && farm.id && membership.id, "signup create missing ids");

  // Session table must also accept writes (post-signup login cookie path).
  const session = await prisma.session.create({
    data: {
      token: randomBytes(24).toString("hex"),
      userId: user.id,
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  assert(session.id, "session create failed");

  await prisma.session.delete({ where: { id: session.id } });
  await prisma.farmMembership.delete({ where: { id: membership.id } });
  await prisma.user.delete({ where: { id: user.id } });
  await prisma.farm.delete({ where: { id: farm.id } });

  console.log("[test-empty-tmp-signup] PASS — empty /tmp boot + signup writes ok");
  console.log(
    JSON.stringify(
      {
        dbFile,
        databaseUrl: process.env.DATABASE_URL,
        email,
        farmSlug: slug,
      },
      null,
      2,
    ),
  );
} catch (err) {
  console.error("[test-empty-tmp-signup] signup path failed", err);
  process.exit(1);
} finally {
  await prisma.$disconnect().catch(() => undefined);
}
