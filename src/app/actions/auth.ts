"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import {
  createSession,
  destroySession,
  requireUser,
  setActiveFarmId,
  verifyPassword,
} from "@/lib/auth";
import { registerFarmAccount } from "@/lib/register-farm";
import { createHash } from "crypto";
import { headers } from "next/headers";
import { takeRateLimit } from "@/lib/rate-limit";

async function clientKey(): Promise<string> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = fwd || h.get("x-real-ip") || "unknown";
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
}

/** Kept for compatibility; preferred path is POST /api/auth/login. */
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

  await createSession(user.id, user.memberships[0]?.farmId ?? null);
  redirect("/dashboard");
}

/** Kept for compatibility; preferred path is POST /api/auth/signup. */
export async function signupAction(formData: FormData) {
  const h = await headers();
  const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const result = await registerFarmAccount({
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    farmName: String(formData.get("farmName") ?? ""),
    city: String(formData.get("city") ?? ""),
    county: String(formData.get("county") ?? ""),
    state: String(formData.get("state") ?? "IN"),
    inviteCode: String(formData.get("inviteCode") ?? ""),
    clientIp: fwd || h.get("x-real-ip") || "unknown",
  });

  if (!result.ok) {
    redirect(`/signup?error=${result.error}`);
  }

  try {
    await createSession(result.userId, result.farmId);
  } catch (err) {
    console.error("[signupAction] session failed", err instanceof Error ? err.message : err);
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
