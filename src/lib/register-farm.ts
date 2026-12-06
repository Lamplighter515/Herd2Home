import { createHash, randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ensureDbSchema } from "@/lib/ensure-schema";
import { hashPassword } from "@/lib/auth";
import { takeRateLimit } from "@/lib/rate-limit";
import { slugify } from "@/lib/slug";
import { recordRequestError } from "@/lib/boot-diag";
import { databaseUrlKind } from "@/lib/db-env";

export type RegisterFarmInput = {
  name: string;
  email: string;
  password: string;
  farmName: string;
  city: string;
  county: string;
  state: string;
  clientIp: string;
  inviteCode?: string;
};

/** Soft caps for hosted multi-tenant growth. */
const SIGNUP_IP_HOUR_LIMIT = 5;
const SIGNUP_IP_DAY_LIMIT = 10;
const SIGNUP_GLOBAL_HOUR_LIMIT = 20;
const MAX_FARMS_TOTAL = 100;

export function signupInviteConfigured(): boolean {
  return Boolean(process.env.SIGNUP_INVITE_CODE?.trim());
}

function inviteCodeOk(provided: string | undefined): boolean {
  const expected = process.env.SIGNUP_INVITE_CODE?.trim();
  if (!expected) return true; // optional — open when unset
  const got = (provided ?? "").trim();
  if (!got || got.length > 200) return false;
  // Constant-time-ish compare for equal-length strings.
  if (got.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= got.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export type RegisterFarmResult =
  | { ok: true; userId: string; farmId: string }
  | { ok: false; error: string; code?: string; reason?: string };

function clientKey(ip: string): string {
  return createHash("sha256").update(ip || "unknown").digest("hex").slice(0, 32);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableLock(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return (
    message.includes("database is locked") ||
    message.includes("SQLITE_BUSY") ||
    message.includes("P1008") ||
    message.includes("P2024") ||
    message.includes("Interactive transactions") ||
    message.includes("Transaction API error")
  );
}

function prismaCode(err: unknown): string | undefined {
  if (err instanceof Prisma.PrismaClientKnownRequestError) return err.code;
  if (err instanceof Prisma.PrismaClientInitializationError) return "P1001";
  if (err instanceof Prisma.PrismaClientRustPanicError) return "panic";
  const message = err instanceof Error ? err.message : String(err);
  const match = message.match(/\bP\d{4}\b/);
  return match?.[0];
}

function prismaMissingTable(err: unknown): string | undefined {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2021") {
    const meta = err.meta as { table?: unknown; modelName?: unknown } | undefined;
    const table = typeof meta?.table === "string" ? meta.table : undefined;
    const model = typeof meta?.modelName === "string" ? meta.modelName : undefined;
    return table || model;
  }
  const message = err instanceof Error ? err.message : String(err);
  const match = message.match(/table `([^`]+)` does not exist/i);
  return match?.[1];
}

function failureReason(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes("Interactive transactions") || message.includes("Transaction API")) {
    return "tx_unsupported";
  }
  if (isRetryableLock(err)) return "db_locked";
  if (message.includes("does not exist") || prismaCode(err) === "P2021") return "missing_table";
  if (message.includes("Unique constraint") || prismaCode(err) === "P2002") return "unique";
  if (message.includes("Foreign key") || prismaCode(err) === "P2003") return "fk";
  if (message.includes("Unable to open") || message.includes("P1001")) return "db_open";
  if (message.includes("query engine") || message.includes("Prisma Client")) return "prisma_engine";
  return "create_failed";
}

async function uniqueFarmSlug(farmName: string): Promise<string> {
  const base = slugify(farmName);
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate =
      attempt === 0 ? base : `${base}-${randomBytes(2).toString("hex")}`;
    const existing = await prisma.farm.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
  }
  return `${base}-${randomBytes(4).toString("hex")}`;
}

/**
 * Sequential creates — no interactive $transaction (unreliable on some hosted SQLite setups).
 */
async function createFarmOwner(params: {
  name: string;
  email: string;
  passwordHash: string;
  farmName: string;
  slug: string;
  city: string;
  county: string;
  state: string;
}) {
  const farm = await prisma.farm.create({
    data: {
      name: params.farmName,
      slug: params.slug,
      city: params.city,
      county: params.county,
      state: params.state,
      tagline: "New farm on Herd 2 Home",
      about: "Farm profile created at signup. Edit details anytime from the operator portal.",
    },
  });

  let user;
  try {
    user = await prisma.user.create({
      data: {
        email: params.email,
        name: params.name,
        passwordHash: params.passwordHash,
      },
    });
  } catch (err) {
    await prisma.farm.delete({ where: { id: farm.id } }).catch(() => undefined);
    throw err;
  }

  try {
    await prisma.farmMembership.create({
      data: {
        userId: user.id,
        farmId: farm.id,
        role: "owner",
      },
    });
  } catch (err) {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => undefined);
    await prisma.farm.delete({ where: { id: farm.id } }).catch(() => undefined);
    throw err;
  }

  return { userId: user.id, farmId: farm.id };
}

/**
 * Create a farmer account + farm + owner membership.
 */
export async function registerFarmAccount(
  input: RegisterFarmInput,
): Promise<RegisterFarmResult> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  const farmName = input.farmName.trim();
  const city = input.city.trim();
  const county = input.county.trim();
  const state = input.state.trim().toUpperCase().slice(0, 2) || "IN";

  const ipKey = clientKey(input.clientIp);
  const ipHour = takeRateLimit(`signup:ip:hour:${ipKey}`, {
    limit: SIGNUP_IP_HOUR_LIMIT,
    windowMs: 60 * 60 * 1000,
  });
  if (!ipHour.ok) return { ok: false, error: "rate", reason: "rate_limited_ip_hour" };

  const ipDay = takeRateLimit(`signup:ip:day:${ipKey}`, {
    limit: SIGNUP_IP_DAY_LIMIT,
    windowMs: 24 * 60 * 60 * 1000,
  });
  if (!ipDay.ok) return { ok: false, error: "rate", reason: "rate_limited_ip_day" };

  const globalHour = takeRateLimit("signup:global:hour", {
    limit: SIGNUP_GLOBAL_HOUR_LIMIT,
    windowMs: 60 * 60 * 1000,
  });
  if (!globalHour.ok) return { ok: false, error: "rate", reason: "rate_limited_global" };

  if (!inviteCodeOk(input.inviteCode)) {
    return { ok: false, error: "invite", reason: "bad_invite" };
  }

  if (!name || !email || !password || !farmName || !city || !county) {
    return { ok: false, error: "missing", reason: "missing_fields" };
  }
  if (!email.includes("@") || email.length > 190) {
    return { ok: false, error: "email", reason: "bad_email" };
  }
  if (password.length < 10) {
    return { ok: false, error: "password", reason: "short_password" };
  }
  if (name.length > 120 || farmName.length > 120 || city.length > 80 || county.length > 80) {
    return { ok: false, error: "missing", reason: "field_too_long" };
  }

  try {
    // Ensure migrations before first query (cold start may race boot migrate).
    const schema = await ensureDbSchema();
    if (!schema.ok) {
      console.error("[registerFarmAccount] schema ensure failed", schema.reason, schema.via);
      recordRequestError({
        message: `[signup] ${schema.reason}`,
        path: "/api/auth/signup",
        method: "POST",
        routePath: "/api/auth/signup",
        routeType: "action",
      });
      return { ok: false, error: "schema", reason: schema.reason };
    }

    const farmCount = await prisma.farm.count();
    if (farmCount >= MAX_FARMS_TOTAL) {
      return { ok: false, error: "full", reason: "farm_cap" };
    }

    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) return { ok: false, error: "exists", reason: "email_taken" };

    const slug = await uniqueFarmSlug(farmName);
    const passwordHash = hashPassword(password);

    let lastErr: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const created = await createFarmOwner({
          name,
          email,
          passwordHash,
          farmName,
          slug: attempt === 0 ? slug : `${slug}-${randomBytes(2).toString("hex")}`,
          city,
          county,
          state,
        });
        return { ok: true, ...created };
      } catch (err) {
        lastErr = err;
        if (isRetryableLock(err) && attempt < 3) {
          await sleep(75 * (attempt + 1));
          continue;
        }
        break;
      }
    }
    throw lastErr;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = prismaCode(err);
    const reason = failureReason(err);
    const missingTable = reason === "missing_table" ? prismaMissingTable(err) : undefined;
    const reasonWithTable = missingTable ? `${reason}:${missingTable}` : reason;
    console.error(
      "[registerFarmAccount]",
      reasonWithTable,
      code ?? "",
      `dbKind=${databaseUrlKind()}`,
      message.slice(0, 400),
    );
    recordRequestError({
      message: `[signup] ${reasonWithTable} ${code ?? ""} ${message}`,
      path: "/api/auth/signup",
      method: "POST",
      routePath: "/api/auth/signup",
      routeType: "action",
    });

    if (reason === "unique" || code === "P2002") {
      return { ok: false, error: "exists", code, reason: reasonWithTable };
    }
    if (reason === "missing_table") {
      return { ok: false, error: "schema", code, reason: reasonWithTable };
    }
    if (reason === "db_locked") {
      return { ok: false, error: "busy", code, reason: reasonWithTable };
    }
    return { ok: false, error: "server", code, reason: reasonWithTable };
  }
}
