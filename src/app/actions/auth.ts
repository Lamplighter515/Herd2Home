"use server";

import { createHash, randomBytes } from "crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { takeRateLimit } from "@/lib/rate-limit";
import { slugify } from "@/lib/slug";
import {
  createSession,
  destroySession,
  hashPassword,
  requireUser,
  setActiveFarmId,
  verifyPassword,
} from "@/lib/auth";

async function clientKey(): Promise<string> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = fwd || h.get("x-real-ip") || "unknown";
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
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

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");

  const ipKey = await clientKey();
  const ipLimit = takeRateLimit(`login:ip:${ipKey}`, {
    limit: 20,
    windowMs: 15 * 60 * 1000,
  });
  if (!ipLimit.ok) {
    redirect("/login?error=rate");
  }

  if (email) {
    const emailLimit = takeRateLimit(`login:email:${email}`, {
      limit: 8,
      windowMs: 15 * 60 * 1000,
    });
    if (!emailLimit.ok) {
      redirect("/login?error=rate");
    }
  }

  const user = await prisma.user.findUnique({
    where: { email },
    include: { memberships: { orderBy: { farm: { name: "asc" } } } },
  });

  if (!user || !verifyPassword(password, user.passwordHash)) {
    redirect("/login?error=1");
  }

  await createSession(user.id);
  if (user.memberships[0]) {
    await setActiveFarmId(user.memberships[0].farmId);
  }
  redirect("/dashboard");
}

export async function signupAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");
  const farmName = String(formData.get("farmName") ?? "").trim();
  const city = String(formData.get("city") ?? "").trim();
  const county = String(formData.get("county") ?? "").trim();
  const state = String(formData.get("state") ?? "IN")
    .trim()
    .toUpperCase()
    .slice(0, 2);

  const ipKey = await clientKey();
  const ipLimit = takeRateLimit(`signup:ip:${ipKey}`, {
    limit: 8,
    windowMs: 60 * 60 * 1000,
  });
  if (!ipLimit.ok) {
    redirect("/signup?error=rate");
  }

  if (!name || !email || !password || !farmName || !city || !county) {
    redirect("/signup?error=missing");
  }
  if (!email.includes("@") || email.length > 190) {
    redirect("/signup?error=email");
  }
  if (password.length < 10) {
    redirect("/signup?error=password");
  }
  if (name.length > 120 || farmName.length > 120 || city.length > 80 || county.length > 80) {
    redirect("/signup?error=missing");
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    redirect("/signup?error=exists");
  }

  const slug = await uniqueFarmSlug(farmName);
  const passwordHash = hashPassword(password);

  let user;
  try {
    user = await prisma.user.create({
      data: {
        email,
        name,
        passwordHash,
        memberships: {
          create: {
            role: "owner",
            farm: {
              create: {
                name: farmName,
                slug,
                city,
                county,
                state: state || "IN",
                tagline: "New farm on Herd 2 Home",
                about: "Farm profile created at signup — edit details anytime from the operator portal.",
              },
            },
          },
        },
      },
      include: { memberships: true },
    });
  } catch (err) {
    console.error("[signup] create failed", err instanceof Error ? err.message : err);
    redirect("/signup?error=server");
  }

  try {
    await createSession(user.id);
    if (user.memberships[0]) {
      await setActiveFarmId(user.memberships[0].farmId);
    }
  } catch (err) {
    console.error("[signup] session failed", err instanceof Error ? err.message : err);
    redirect("/signup?error=session");
  }

  redirect("/dashboard");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function switchFarmAction(formData: FormData) {
  const user = await requireUser();
  const farmId = String(formData.get("farmId") ?? "");
  if (!farmId) return;

  const membership = await prisma.farmMembership.findUnique({
    where: { userId_farmId: { userId: user.id, farmId } },
  });
  if (!membership) {
    redirect("/dashboard");
  }

  await setActiveFarmId(farmId);
  redirect("/dashboard");
}
