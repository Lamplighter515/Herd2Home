/**
 * Empty Postgres database boot: migrate + ensure + signup write path.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import {
  assert,
  require,
  resetPublicSchema,
  runEnsure,
  testDatabaseUrl,
  wipeReadyFiles,
} from "./test-helpers.mjs";

const databaseUrl = testDatabaseUrl();
const readyPath = "/tmp/herd2home-db-ready.json";

console.log("[test-empty-db-boot] resetting public schema");
wipeReadyFiles();
await resetPublicSchema(databaseUrl);

console.log("[test-empty-db-boot] running ensure-pilot-seed on empty DB");
const status = runEnsure(databaseUrl);
assert(status === 0, `ensure-pilot-seed exited ${status}`);
assert(existsSync(readyPath), "ready file missing after ensure");

const ready = JSON.parse(readFileSync(readyPath, "utf8"));
assert(ready.ok === true, `ready.ok=${ready.ok} detail=${ready.detail}`);
assert(ready.databaseUrlKind === "postgres", `databaseUrlKind=${ready.databaseUrlKind}`);

process.env.DATABASE_URL = databaseUrl;
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const email = `empty-boot-${Date.now()}@herd2home.test`;
const slug = `empty-boot-${randomBytes(3).toString("hex")}`;

try {
  for (const table of ["User", "Farm", "FarmMembership", "Session"]) {
    const rows = await prisma.$queryRawUnsafe(
      `select 1 as ok from information_schema.tables
       where table_schema = 'public' and table_name = $1`,
      table,
    );
    assert(rows.length === 1, `missing table ${table}`);
  }

  const farm = await prisma.farm.create({
    data: {
      name: "Empty Boot Signup Farm",
      slug,
      city: "Testville",
      county: "Test",
      state: "IN",
      tagline: "empty-db signup",
      about: "created by test-empty-db-boot",
    },
  });
  const passwordHash = createHash("sha256").update("signup-test-password").digest("hex");
  const user = await prisma.user.create({
    data: { email, name: "Empty Boot Farmer", passwordHash },
  });
  const membership = await prisma.farmMembership.create({
    data: { userId: user.id, farmId: farm.id, role: "owner" },
  });
  const session = await prisma.session.create({
    data: {
      token: randomBytes(24).toString("hex"),
      userId: user.id,
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  assert(user.id && farm.id && membership.id && session.id, "signup creates missing ids");

  await prisma.session.delete({ where: { id: session.id } });
  await prisma.farmMembership.delete({ where: { id: membership.id } });
  await prisma.user.delete({ where: { id: user.id } });
  await prisma.farm.delete({ where: { id: farm.id } });

  console.log("[test-empty-db-boot] PASS — empty Postgres boot + signup writes ok");
} catch (err) {
  console.error("[test-empty-db-boot] failed", err);
  process.exit(1);
} finally {
  await prisma.$disconnect().catch(() => undefined);
}
