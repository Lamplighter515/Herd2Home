/**
 * Runtime helper for `pnpm start`: push schema and seed once when the DB is empty.
 * Never runs during `next build`. Requires PILOT_PASSWORD in production / Cursor.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: "inherit", env: process.env });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run("pnpm", ["exec", "prisma", "db", "push", "--skip-generate"]);

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

try {
  const users = await prisma.user.count();
  if (users === 0) {
    console.log("[ensure-pilot-seed] empty database — running pilot seed once");
    run("pnpm", ["db:seed"]);
  } else {
    console.log("[ensure-pilot-seed] database already seeded — skipping");
  }
} finally {
  await prisma.$disconnect();
}
