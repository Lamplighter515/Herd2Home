"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hashPassword, requireFarmContext } from "@/lib/auth";
import {
  canAssignRole,
  canManageTeam,
  isFarmRole,
  normalizeFarmRole,
  type FarmRole,
} from "@/lib/roles";

function teamRedirect(error?: string): never {
  redirect(error ? `/team?error=${error}` : "/team?ok=1");
}

export async function addFarmMemberAction(formData: FormData) {
  const { farm, user: actor, role: actorRole } = await requireFarmContext();
  if (!canManageTeam(actorRole)) {
    teamRedirect("forbidden");
  }

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");
  const rawRole = String(formData.get("role") ?? "worker");
  const role: FarmRole = isFarmRole(rawRole) ? rawRole : "worker";

  if (!email || !email.includes("@")) {
    teamRedirect("email");
  }
  if (!canAssignRole(actorRole, role)) {
    teamRedirect("forbidden");
  }

  let member = await prisma.user.findUnique({ where: { email } });
  if (!member) {
    if (!name) teamRedirect("missing");
    if (password.length < 10) teamRedirect("password");
    member = await prisma.user.create({
      data: {
        email,
        name,
        passwordHash: hashPassword(password),
      },
    });
  }

  if (member.id === actor.id) {
    teamRedirect("self");
  }

  const existing = await prisma.farmMembership.findUnique({
    where: { userId_farmId: { userId: member.id, farmId: farm.id } },
  });
  if (existing) {
    teamRedirect("exists");
  }

  await prisma.farmMembership.create({
    data: {
      userId: member.id,
      farmId: farm.id,
      role,
    },
  });

  teamRedirect();
}

export async function updateFarmMemberRoleAction(formData: FormData) {
  const { farm, user: actor, role: actorRole } = await requireFarmContext();
  if (actorRole !== "owner") {
    teamRedirect("forbidden");
  }

  const membershipId = String(formData.get("membershipId") ?? "");
  const rawRole = String(formData.get("role") ?? "");
  if (!membershipId || !isFarmRole(rawRole)) {
    teamRedirect("missing");
  }

  const membership = await prisma.farmMembership.findFirst({
    where: { id: membershipId, farmId: farm.id },
  });
  if (!membership) {
    teamRedirect("missing");
  }

  if (membership.userId === actor.id && rawRole !== "owner") {
    const owners = await prisma.farmMembership.count({
      where: { farmId: farm.id, role: "owner" },
    });
    if (owners <= 1) {
      teamRedirect("lastowner");
    }
  }

  if (normalizeFarmRole(membership.role) === "owner" && rawRole !== "owner") {
    const owners = await prisma.farmMembership.count({
      where: { farmId: farm.id, role: "owner" },
    });
    if (owners <= 1) {
      teamRedirect("lastowner");
    }
  }

  await prisma.farmMembership.update({
    where: { id: membership.id },
    data: { role: rawRole },
  });

  teamRedirect();
}

export async function removeFarmMemberAction(formData: FormData) {
  const { farm, user: actor, role: actorRole } = await requireFarmContext();
  if (!canManageTeam(actorRole)) {
    teamRedirect("forbidden");
  }

  const membershipId = String(formData.get("membershipId") ?? "");
  if (!membershipId) {
    teamRedirect("missing");
  }

  const membership = await prisma.farmMembership.findFirst({
    where: { id: membershipId, farmId: farm.id },
  });
  if (!membership) {
    teamRedirect("missing");
  }

  const targetRole = normalizeFarmRole(membership.role);
  // Owners can remove anyone (except last owner below). Managers may only remove workers.
  // Anyone may remove themselves.
  if (membership.userId !== actor.id) {
    if (actorRole === "manager" && targetRole !== "worker") {
      teamRedirect("forbidden");
    }
    if (actorRole === "worker") {
      teamRedirect("forbidden");
    }
  }

  if (targetRole === "owner") {
    const owners = await prisma.farmMembership.count({
      where: { farmId: farm.id, role: "owner" },
    });
    if (owners <= 1) {
      teamRedirect("lastowner");
    }
  }

  await prisma.farmMembership.delete({ where: { id: membership.id } });

  if (membership.userId === actor.id) {
    redirect("/dashboard");
  }

  teamRedirect();
}
