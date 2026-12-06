import "./db-env";
import { PrismaClient } from "@prisma/client";
import { ensureDbSchema } from "@/lib/ensure-schema";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

/**
 * Sync Prisma client for existing call sites.
 * Prefer getPrisma() on paths that need schema to exist first.
 */
export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

/**
 * Lazy getter: ensure schema on this instance, then return Prisma.
 * Hosted /tmp may be empty on each cold start — never query before this.
 */
export async function getPrisma() {
  const ready = await ensureDbSchema();
  if (!ready.ok) {
    const err = new Error(`database_schema_not_ready:${ready.reason}`);
    (err as Error & { ensureReason?: string }).ensureReason = ready.reason;
    throw err;
  }
  return prisma;
}
