import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";

const ERRORS: Record<string, { text: string; signupHint?: boolean }> = {
  rate: {
    text: "Too many sign-in attempts. Wait a few minutes and try again.",
  },
  missing: {
    text: "No account found for that email. Sign up to create one — accounts reset when the hosted instance restarts.",
    signupHint: true,
  },
  schema: {
    text: "The farm database is still starting or unreachable. Check /status, wait a few seconds, then try again.",
  },
  origin: {
    text: "Sign-in was blocked by a security check. Open this app directly (not an embedded preview) and try again.",
  },
  "1": {
    text: "Invalid email or password.",
  },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await getSessionUser();
  if (user) redirect("/dashboard");
  const params = await searchParams;
  const error = params.error ? ERRORS[params.error] ?? ERRORS["1"] : null;

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="card w-full max-w-md p-8">
        <h1 className="brand-title text-center text-3xl text-[var(--brand)]">Herd 2 Home</h1>
        <p className="muted mt-3 text-center text-sm leading-relaxed">
          Indiana pilot — herd records through locker processing into freezer inventory and local
          pickup.
        </p>

        {/* Classic HTML POST — do not use a Server Action here; the apps proxy breaks Action CSRF. */}
        <form
          action="/api/auth/login"
          method="post"
          acceptCharset="utf-8"
          className="mt-8 flex flex-col gap-4"
        >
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
              autoComplete="current-password"
            />
          </div>
          {error ? (
            <p className="text-sm font-semibold text-red-700" role="alert">
              {error.text}{" "}
              {error.signupHint ? (
                <a href="/signup" className="underline">
                  Create an account
                </a>
              ) : null}
            </p>
          ) : null}
          <button type="submit" className="btn w-full">
            Sign in
          </button>
        </form>

        <p className="mt-5 text-center text-sm">
          New farm?{" "}
          <a href="/signup" className="font-semibold text-[var(--brand)]">
            Create an account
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
