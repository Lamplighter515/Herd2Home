export const FARM_ROLES = ["owner", "manager", "worker"] as const;
export type FarmRole = (typeof FARM_ROLES)[number];

export const ROLE_LABELS: Record<FarmRole, string> = {
  owner: "Owner",
  manager: "Farm manager",
  worker: "Worker",
};

export function isFarmRole(value: string): value is FarmRole {
  return (FARM_ROLES as readonly string[]).includes(value);
}

export function normalizeFarmRole(value: string | null | undefined): FarmRole {
  if (value && isFarmRole(value)) return value;
  return "worker";
}

/** Owners manage the full team; managers may add/remove workers only. */
export function canManageTeam(role: FarmRole): boolean {
  return role === "owner" || role === "manager";
}

/** Owners/managers may mutate herd & costs; workers are read-only there. */
export function canManageHerd(role: FarmRole): boolean {
  return role === "owner" || role === "manager";
}

export function canAssignRole(actor: FarmRole, target: FarmRole): boolean {
  if (actor === "owner") return true;
  if (actor === "manager") return target === "worker";
  return false;
}
