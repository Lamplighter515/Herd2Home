import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { takeRateLimit } from "@/lib/rate-limit";
import { slugify } from "@/lib/slug";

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
  | { ok: false; error: string };

function clientKey(ip: string): string {
  return createHash("sha256").update(ip || "unknown").digest("hex").slice(0, 32);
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
 * Create a farmer account + farm + owner membership.
 * Uses an explicit transaction (not nested creates) for reliable SQLite writes.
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
  const state = (input.state.trim().toUpperCase().slice(0, 2) || "IN");

  const ipLimit = takeRateLimit(`signup:ip:${clientKey(input.clientIp)}`, {
    limit: 8,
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

    const created = await prisma.$transaction(async (tx) => {
      const farm = await tx.farm.create({
        data: {
          name: farmName,
          slug,
          city,
          county,
          state,
          tagline: "New farm on Herd 2 Home",
          about:
            "Farm profile created at signup. Edit details anytime from the operator portal.",
        },
      });
      const user = await tx.user.create({
        data: {
          email,
          name,
          passwordHash,
        },
      });
      await tx.farmMembership.create({
        data: {
          userId: user.id,
          farmId: farm.id,
          role: "owner",
        },
      });
      return { userId: user.id, farmId: farm.id };
    });

    return { ok: true, ...created };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[registerFarmAccount] failed", message.slice(0, 300));
    // Unique race after the exists check.
    if (message.includes("Unique constraint") || message.includes("P2002")) {
      return { ok: false, error: "exists" };
    }
    return { ok: false, error: "server" };
  }
}
