import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { signupInviteConfigured } from "@/lib/register-farm";

const ERRORS: Record<string, string> = {
  rate: "Too many signup attempts from this network. Try again later.",
  missing: "Fill in every required field.",
  email: "Enter a valid email address.",
  password: "Password must be at least 10 characters.",
  exists: "An account with that email already exists. Sign in instead.",
  invite: "That signup invite code is not valid.",
  full: "This pilot is at capacity for new farms. Ask the operator for access.",
  server: "Could not create your account. Try again in a moment.",
  schema:
    "The farm database is still starting or unreachable. Wait a few seconds, check /status, then try again.",
  busy: "The farm database is busy. Wait a moment and try again.",
  session: "Account was created but sign-in failed. Try signing in.",
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; code?: string; reason?: string }>;
}) {
  const user = await getSessionUser();
  if (user) redirect("/dashboard");
  const params = await searchParams;
  const detail = [params.code, params.reason].filter(Boolean).join(" / ");
  const errorText = params.error
    ? `${ERRORS[params.error] ?? ERRORS.server}${detail ? ` (${detail})` : ""}`
    : null;
  const needsInvite = signupInviteConfigured();

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="card w-full max-w-lg p-8">
        <h1 className="brand-title text-center text-3xl text-[var(--brand)]">Create farm account</h1>
        <p className="muted mt-3 text-center text-sm leading-relaxed">
          Sign up to manage your herd, freezer inventory, and pickup orders on Herd 2 Home.
        </p>

        <form action="/api/auth/signup" method="post" className="mt-8 flex flex-col gap-4">
          <div className="field">
            <label htmlFor="name">Your name</label>
            <input id="name" name="name" type="text" required autoComplete="name" />
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" required autoComplete="username" />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
            />
            <p className="muted mt-1 text-xs">At least 10 characters.</p>
          </div>

          {needsInvite ? (
            <div className="field">
              <label htmlFor="inviteCode">Invite code</label>
              <input
                id="inviteCode"
                name="inviteCode"
                type="text"
                required
                autoComplete="off"
                spellCheck={false}
              />
              <p className="muted mt-1 text-xs">Required for this pilot.</p>
            </div>
          ) : null}

          <hr className="my-1 border-[var(--line)]" />

          <div className="field">
            <label htmlFor="farmName">Farm name</label>
            <input id="farmName" name="farmName" type="text" required autoComplete="organization" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="field">
              <label htmlFor="city">City</label>
              <input id="city" name="city" type="text" required autoComplete="address-level2" />
            </div>
            <div className="field">
              <label htmlFor="county">County</label>
              <input id="county" name="county" type="text" required />
            </div>
          </div>
          <div className="field">
            <label htmlFor="state">State</label>
            <input
              id="state"
              name="state"
              type="text"
              defaultValue="IN"
              maxLength={2}
              required
              autoComplete="address-level1"
            />
          </div>

          {errorText ? (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-red-700">{errorText}</p>
              {params.error === "schema" ? (
                <p className="text-center text-xs">
                  <a href="/status" className="font-semibold text-[var(--brand)]">
                    Check database status
                  </a>
                </p>
              ) : null}
            </div>
          ) : null}

          <button type="submit" className="btn w-full">
            Create account
          </button>
        </form>

        <p className="mt-5 text-center text-sm">
          Already have an account?{" "}
          <a href="/login" className="font-semibold text-[var(--brand)]">
            Sign in
          </a>
        </p>
        <p className="mt-2 text-center text-sm">
          <a href="/shop" className="font-semibold text-[var(--brand)]">
            ← Public buyer shop
          </a>
        </p>
      </div>
    </div>
  );
}
