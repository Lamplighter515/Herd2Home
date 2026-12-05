import { requireFarmContext } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/PageHeader";
import {
  canAssignRole,
  canManageTeam,
  FARM_ROLES,
  normalizeFarmRole,
  ROLE_LABELS,
  type FarmRole,
} from "@/lib/roles";
import {
  addFarmMemberAction,
  removeFarmMemberAction,
  updateFarmMemberRoleAction,
} from "@/app/actions/team";

const ERRORS: Record<string, string> = {
  forbidden: "You do not have permission to change the team.",
  email: "Enter a valid email address.",
  missing: "Fill in the required fields.",
  password: "New accounts need a password of at least 10 characters.",
  exists: "That person is already on this farm.",
  self: "You are already on this farm.",
  lastowner: "Keep at least one owner on the farm.",
};

export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { farm, user, role } = await requireFarmContext();
  const params = await searchParams;
  const canEdit = canManageTeam(role);

  const members = await prisma.farmMembership.findMany({
    where: { farmId: farm.id },
    include: { user: true },
    orderBy: [{ role: "asc" }, { user: { name: "asc" } }],
  });

  const assignableRoles: FarmRole[] =
    role === "owner" ? [...FARM_ROLES] : role === "manager" ? ["worker"] : [];

  return (
    <div>
      <PageHeader
        farmName={farm.name}
        title="Farm team"
        description="Give owners, farm managers, and workers shared access to this farm’s herd management."
      />

      {params.ok ? (
        <p className="card mb-4 border-[var(--brand)] bg-[color-mix(in_srgb,var(--brand)_8%,white)] p-4 text-sm">
          Team updated.
        </p>
      ) : null}
      {params.error ? (
        <p className="mb-4 text-sm font-semibold text-red-700">
          {ERRORS[params.error] ?? "Could not update the team."}
        </p>
      ) : null}

      <div className="card mb-6 overflow-hidden">
        <div className="border-b border-[var(--line)] px-5 py-4">
          <h2 className="text-xl">People on {farm.name}</h2>
          <p className="muted mt-1 text-sm">Your role: {ROLE_LABELS[role]}</p>
        </div>
        <ul className="divide-y divide-[var(--line)]">
          {members.map((member) => {
            const memberRole = normalizeFarmRole(member.role);
            const isYou = member.userId === user.id;
            return (
              <li key={member.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="font-semibold">
                    {member.user.name}
                    {isYou ? <span className="muted font-normal"> (you)</span> : null}
                  </div>
                  <div className="muted text-sm">{member.user.email}</div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {role === "owner" ? (
                    <form action={updateFarmMemberRoleAction} className="flex items-center gap-2">
                      <input type="hidden" name="membershipId" value={member.id} />
                      <select
                        name="role"
                        defaultValue={memberRole}
                        className="rounded-full border border-[var(--line)] bg-white px-3 py-1.5 text-sm"
                      >
                        {FARM_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                      <button type="submit" className="text-sm font-semibold text-[var(--brand)]">
                        Save role
                      </button>
                    </form>
                  ) : (
                    <span className="rounded-full border border-[var(--line)] px-3 py-1 text-sm">
                      {ROLE_LABELS[memberRole]}
                    </span>
                  )}
                  {canEdit &&
                  (role === "owner" || canAssignRole(role, memberRole)) &&
                  !(isYou && memberRole === "owner" && members.filter((m) => m.role === "owner").length <= 1) ? (
                    <form action={removeFarmMemberAction}>
                      <input type="hidden" name="membershipId" value={member.id} />
                      <button type="submit" className="text-sm font-semibold text-red-700">
                        {isYou ? "Leave farm" : "Remove"}
                      </button>
                    </form>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {canEdit ? (
        <div className="card p-5">
          <h2 className="text-xl">Add someone to this farm</h2>
          <p className="muted mt-2 text-sm">
            If they already have a Herd 2 Home login, we link that account. If not, create one with a
            temporary password and share it with them.
          </p>
          <form action={addFarmMemberAction} className="mt-5 grid max-w-xl gap-4">
            <div className="field">
              <label htmlFor="name">Name (required for new accounts)</label>
              <input id="name" name="name" type="text" autoComplete="name" />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" required autoComplete="email" />
            </div>
            <div className="field">
              <label htmlFor="password">Temporary password (new accounts only)</label>
              <input
                id="password"
                name="password"
                type="password"
                minLength={10}
                autoComplete="new-password"
              />
              <p className="muted mt-1 text-xs">At least 10 characters when creating a new login.</p>
            </div>
            <div className="field">
              <label htmlFor="role">Role</label>
              <select
                id="role"
                name="role"
                defaultValue={assignableRoles[0] ?? "worker"}
                className="rounded-xl border border-[var(--line)] bg-white px-3 py-2"
              >
                {assignableRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn w-fit">
              Add to farm
            </button>
          </form>
        </div>
      ) : (
        <p className="muted text-sm">
          Ask a farm owner or manager if you need someone else added to this farm.
        </p>
      )}
    </div>
  );
}
