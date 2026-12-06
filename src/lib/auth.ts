import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "crypto";
import { compareSync, hashSync } from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { canManageHerd, normalizeFarmRole } from "@/lib/roles";

const SESSION_COOKIE = "h2h_session";
const SESSION_DAYS = 14;

function cookieSecure() {
  // Opt-in for HTTPS; Cursor-hosted apps always serve HTTPS.
  return (
    process.env.COOKIE_SECURE === "true" || Boolean(process.env.CURSOR_APP_ID)
  );
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type IssuedSession = {
  token: string;
  expiresAt: Date;
  farmId: string | null;
  secure: boolean;
};

/** Persist a session row and return values to set on a Response or cookie jar. */
export async function issueSession(
  userId: string,
  farmId?: string | null,
  opts?: { secure?: boolean },
): Promise<IssuedSession> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: {
      token: hashToken(token),
      userId,
      expiresAt,
    },
  });
  return {
    token,
    expiresAt,
    farmId: farmId ?? null,
    secure: opts?.secure ?? cookieSecure(),
  };
}

/** Apply session cookies via next/headers (Server Actions). */
export async function createSession(userId: string, farmId?: string | null) {
  const session = await issueSession(userId, farmId);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: session.secure,
    path: "/",
    expires: session.expiresAt,
  });
  if (session.farmId) {
    jar.set("h2h_farm", session.farmId, {
      httpOnly: true,
      sameSite: "lax",
      secure: session.secure,
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
}

/** Apply session cookies on a Route Handler redirect response. */
export function applySessionCookies(
  store: { set: (name: string, value: string, options: Record<string, unknown>) => void },
  session: IssuedSession,
) {
  store.set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: session.secure,
    path: "/",
    expires: session.expiresAt,
  });
  if (session.farmId) {
    store.set("h2h_farm", session.farmId, {
      httpOnly: true,
      sameSite: "lax",
      secure: session.secure,
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { token: hashToken(token) } });
  }
  jar.delete(SESSION_COOKIE);
}

export async function getSessionUser() {
  try {
    const { ensureDbSchema } = await import("@/lib/ensure-schema");
    const schema = await ensureDbSchema();
    if (!schema.ok) {
      console.error("[auth] schema not ready", schema.reason);
      return null;
    }

    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE)?.value;
    if (!token) return null;

    const session = await prisma.session.findUnique({
      where: { token: hashToken(token) },
      include: {
        user: {
          include: {
            memberships: {
              include: { farm: true },
              orderBy: { farm: { name: "asc" } },
            },
          },
        },
      },
    });

    if (!session || session.expiresAt < new Date()) {
      if (session) {
        await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
      }
      return null;
    }

    return session.user;
  } catch (err) {
    // Hosted cold-start / DB issues must not take down public pages with a digest page.
    console.error("[auth] getSessionUser failed", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function requireUser() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export async function getActiveFarmId(userId: string): Promise<string | null> {
  const jar = await cookies();
  const cookieFarm = jar.get("h2h_farm")?.value;
  const memberships = await prisma.farmMembership.findMany({
    where: { userId },
    include: { farm: true },
    orderBy: { farm: { name: "asc" } },
  });
  if (memberships.length === 0) return null;
  if (cookieFarm && memberships.some((m) => m.farmId === cookieFarm)) {
    return cookieFarm;
  }
  return memberships[0].farmId;
}

export async function setActiveFarmId(farmId: string) {
  const jar = await cookies();
  jar.set("h2h_farm", farmId, {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(),
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

export async function requireFarmContext() {
  const user = await requireUser();
  const farmId = await getActiveFarmId(user.id);
  if (!farmId) {
    // Signed in but no farm — send to signup rather than a digest 500.
    redirect("/signup?error=missing");
  }
  const membership = user.memberships.find((m) => m.farmId === farmId);
  if (!membership) redirect("/login");
  const role = normalizeFarmRole(membership.role);
  return {
    user,
    farm: membership.farm,
    farms: user.memberships.map((m) => m.farm),
    membership,
    role,
  };
}

/** Owner/manager only — workers cannot mutate herd or cost data. */
export async function requireHerdManager(redirectTo = "/herd?error=forbidden") {
  const ctx = await requireFarmContext();
  if (!canManageHerd(ctx.role)) {
    redirect(redirectTo);
  }
  return ctx;
}

export function verifyPassword(password: string, passwordHash: string) {
  return compareSync(password, passwordHash);
}

export function hashPassword(password: string) {
  return hashSync(password, 10);
}
