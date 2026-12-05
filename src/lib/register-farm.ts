import { createHash, randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { takeRateLimit } from "@/lib/rate-limit";
import { slugify } from "@/lib/slug";
import { recordRequestError } from "@/lib/boot-diag";

export type RegisterFarmInput = {
  name: string;
  email: string;
  password: string;
  farmName: string;
  city: string;
  county: string;
  state: string;
  clientIp: string;
};

export type RegisterFarmResult =
  | { ok: true; userId: string; farmId: string }
  | { ok: false; error: string; code?: string };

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
    message.includes("P2024")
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
  // Nested create is one Prisma write graph — fewer lock windows than multi-step TX.
  const user = await prisma.user.create({
    data: {
      email: params.email,
      name: params.name,
      passwordHash: params.passwordHash,
      memberships: {
        create: {
          role: "owner",
          farm: {
            create: {
              name: params.farmName,
              slug: params.slug,
              city: params.city,
              county: params.county,
              state: params.state,
              tagline: "New farm on Herd 2 Home",
              about:
                "Farm profile created at signup. Edit details anytime from the operator portal.",
            },
          },
        },
      },
    },
    include: { memberships: true },
  });

  const farmId = user.memberships[0]?.farmId;
  if (!farmId) {
    throw new Error("membership missing after create");
  }
  return { userId: user.id, farmId };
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

  const ipLimit = takeRateLimit(`signup:ip:${clientKey(input.clientIp)}`, {
    limit: 20,
    windowMs: 60 * 60 * 1000,
  });
  if (!ipLimit.ok) return { ok: false, error: "rate" };

  if (!name || !email || !password || !farmName || !city || !county) {
    return { ok: false, error: "missing" };
  }
  if (!email.includes("@") || email.length > 190) {
    return { ok: false, error: "email" };
  }
  if (password.length < 10) {
    return { ok: false, error: "password" };
  }
  if (name.length > 120 || farmName.length > 120 || city.length > 80 || county.length > 80) {
    return { ok: false, error: "missing" };
  }

  try {
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) return { ok: false, error: "exists" };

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
    console.error("[registerFarmAccount] failed", code ?? "", message.slice(0, 400));
    recordRequestError({
      message: `[signup] ${code ?? "unknown"} ${message}`,
      path: "/api/auth/signup",
      method: "POST",
      routePath: "/api/auth/signup",
      routeType: "action",
    });

    if (message.includes("Unique constraint") || code === "P2002") {
      return { ok: false, error: "exists", code };
    }
    if (code === "P2021" || message.includes("does not exist")) {
      return { ok: false, error: "schema", code };
    }
    if (isRetryableLock(err)) {
      return { ok: false, error: "busy", code };
    }
    return { ok: false, error: "server", code };
  }
}
