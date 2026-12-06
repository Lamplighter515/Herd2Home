import { resetEnsureSchemaCacheForTests, ensureDbSchema } from "../src/lib/ensure-schema";
import { registerFarmAccount } from "../src/lib/register-farm";
import { prisma } from "../src/lib/prisma";

async function main() {
  resetEnsureSchemaCacheForTests();

  const ensured = await ensureDbSchema();
  console.log("[lazy-helper] ensure", ensured);
  if (!ensured.ok) {
    console.error("[lazy-helper] ensure failed");
    process.exit(1);
  }

  const tables = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
    `SELECT name FROM sqlite_master WHERE type='table' AND name IN ('User','Farm','FarmMembership','Session') ORDER BY name`,
  );
  console.log(
    "[lazy-helper] tables",
    tables.map((t) => t.name).join(","),
  );
  for (const need of ["User", "Farm", "FarmMembership", "Session"]) {
    if (!tables.some((t) => t.name === need)) {
      console.error("[lazy-helper] missing", need);
      process.exit(1);
    }
  }

  const email = `lazy-${Date.now()}@herd2home.test`;
  const result = await registerFarmAccount({
    name: "Lazy Farmer",
    email,
    password: "passwordok1",
    farmName: "Lazy Schema Farm",
    city: "Greencastle",
    county: "Putnam",
    state: "IN",
    clientIp: "127.0.0.1",
  });
  console.log("[lazy-helper] signup", result);
  await prisma.$disconnect();

  if (!result.ok) {
    process.exit(1);
  }
  console.log("[test-lazy-schema-signup] PASS");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
