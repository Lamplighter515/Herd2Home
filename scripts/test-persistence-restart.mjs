/**
 * Account survives a simulated restart: ensure → create user → re-ensure → user still there.
 * Proves we no longer wipe ephemeral storage on boot.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  assert,
  require,
  resetPublicSchema,
  runEnsure,
  testDatabaseUrl,
  wipeReadyFiles,
} from "./test-helpers.mjs";

const databaseUrl = testDatabaseUrl();

console.log("[test-persistence-restart] resetting + first ensure");
wipeReadyFiles();
await resetPublicSchema(databaseUrl);
assert(runEnsure(databaseUrl) === 0, "first ensure failed");

process.env.DATABASE_URL = databaseUrl;
const { PrismaClient } = require("@prisma/client");
let prisma = new PrismaClient();

const email = `persist-${Date.now()}@herd2home.test`;
const slug = `persist-${randomBytes(3).toString("hex")}`;
const passwordHash = createHash("sha256").update("persist-password").digest("hex");

let userId;
let farmId;
try {
  const farm = await prisma.farm.create({
    data: {
      name: "Persistence Farm",
      slug,
      city: "Restartville",
      county: "Test",
      state: "IN",
    },
  });
  const user = await prisma.user.create({
    data: { email, name: "Persist Farmer", passwordHash },
  });
  await prisma.farmMembership.create({
    data: { userId: user.id, farmId: farm.id, role: "owner" },
  });
  userId = user.id;
  farmId = farm.id;
  console.log("[test-persistence-restart] created account");
} finally {
  await prisma.$disconnect().catch(() => undefined);
}

console.log("[test-persistence-restart] simulating restart (re-ensure, new Prisma client)");
wipeReadyFiles();
assert(runEnsure(databaseUrl) === 0, "second ensure failed");

prisma = new PrismaClient();
try {
  const user = await prisma.user.findUnique({ where: { email } });
  assert(user, "user missing after restart ensure");
  assert(user.id === userId, "user id changed after restart");
  const farm = await prisma.farm.findUnique({ where: { id: farmId } });
  assert(farm, "farm missing after restart ensure");
  assert(farm.slug === slug, "farm slug changed after restart");
  const membership = await prisma.farmMembership.findFirst({
    where: { userId, farmId },
  });
  assert(membership, "membership missing after restart ensure");

  // Seed must stay idempotent: farms already exist → no wipe.
  const farmCount = await prisma.farm.count();
  assert(farmCount >= 1, "farms wiped on restart");

  console.log("[test-persistence-restart] PASS — account survived restart ensure");
} catch (err) {
  console.error("[test-persistence-restart] failed", err);
  process.exit(1);
} finally {
  await prisma.$disconnect().catch(() => undefined);
}
