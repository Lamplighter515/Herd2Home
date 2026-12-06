/**
 * Signup then login: create farm+user via register path shape, verify password, issue session.
 */
import { createHash, randomBytes } from "node:crypto";
import { compareSync, hashSync } from "bcryptjs";
import {
  assert,
  require,
  resetPublicSchema,
  runEnsure,
  testDatabaseUrl,
  wipeReadyFiles,
} from "./test-helpers.mjs";

const databaseUrl = testDatabaseUrl();

console.log("[test-signup-login] resetting + ensure");
wipeReadyFiles();
await resetPublicSchema(databaseUrl);
assert(runEnsure(databaseUrl) === 0, "ensure failed");

process.env.DATABASE_URL = databaseUrl;
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const email = `signup-login-${Date.now()}@herd2home.test`;
const password = "SignupLoginPass1!";
const slug = `signup-login-${randomBytes(3).toString("hex")}`;

try {
  const passwordHash = hashSync(password, 10);
  const farm = await prisma.farm.create({
    data: {
      name: "Signup Login Farm",
      slug,
      city: "Loginville",
      county: "Test",
      state: "IN",
    },
  });
  const user = await prisma.user.create({
    data: {
      email: email.toLowerCase(),
      name: "Signup Login Farmer",
      passwordHash,
    },
  });
  await prisma.farmMembership.create({
    data: { userId: user.id, farmId: farm.id, role: "owner" },
  });

  // Login path: find user by email, verify password, create session token hash.
  const found = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  assert(found, "login lookup missed user");
  assert(compareSync(password, found.passwordHash), "password verify failed");

  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const session = await prisma.session.create({
    data: {
      token: tokenHash,
      userId: found.id,
      expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
    },
  });
  assert(session.id, "session create failed");

  const sessionLookup = await prisma.session.findUnique({
    where: { token: tokenHash },
    include: { user: true },
  });
  assert(sessionLookup?.user.email === email.toLowerCase(), "session→user lookup failed");

  console.log("[test-signup-login] PASS — signup then login ok");
} catch (err) {
  console.error("[test-signup-login] failed", err);
  process.exit(1);
} finally {
  await prisma.$disconnect().catch(() => undefined);
}
