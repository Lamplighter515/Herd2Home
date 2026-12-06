import { databaseUrlKind, resolveDatabaseUrl } from "@/lib/db-env";
import { ensureDbSchema, resetEnsureSchemaCache } from "@/lib/ensure-schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Public, secret-free readiness page when the farm database is unreachable
 * or still applying schema. Never prints connection strings.
 */
export default async function StatusPage() {
  const urlKind = databaseUrlKind();
  const hasUrl = Boolean(resolveDatabaseUrl());

  let schemaOk = false;
  let schemaReason = "not_checked";
  let schemaVia: string | null = null;
  let select1 = false;
  let selectError: string | null = null;

  if (hasUrl) {
    // Allow a fresh check each load while recovering from a cold DB.
    resetEnsureSchemaCache();
    const schema = await ensureDbSchema();
    schemaOk = schema.ok;
    schemaReason = schema.reason;
    schemaVia = schema.via ?? null;

    try {
      const { prisma } = await import("@/lib/prisma");
      await prisma.$queryRaw`SELECT 1`;
      select1 = true;
    } catch (err) {
      select1 = false;
      const message = err instanceof Error ? err.message : String(err);
      selectError = message
        .replace(/postgres(ql)?:\/\/[^\s"']+/gi, "postgres://[redacted]")
        .slice(0, 160);
    }
  } else {
    schemaReason = "database_url_missing";
  }

  const reachable = hasUrl && (schemaOk || select1);
  const title = reachable
    ? "Farm database is ready"
    : hasUrl
      ? "Farm database is still starting"
      : "Farm database is not configured";

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="card w-full max-w-lg p-8">
        <h1 className="brand-title text-center text-3xl text-[var(--brand)]">System status</h1>
        <p className="muted mt-3 text-center text-sm leading-relaxed">{title}</p>

        <dl className="mt-8 space-y-3 text-sm">
          <div className="flex justify-between gap-4 border-b border-[var(--line)] pb-2">
            <dt className="muted">Database URL</dt>
            <dd className="font-medium">{urlKind}</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-[var(--line)] pb-2">
            <dt className="muted">Schema</dt>
            <dd className="font-medium">{schemaOk ? "ready" : "not ready"}</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-[var(--line)] pb-2">
            <dt className="muted">Reason</dt>
            <dd className="font-mono text-xs">{schemaReason}</dd>
          </div>
          {schemaVia ? (
            <div className="flex justify-between gap-4 border-b border-[var(--line)] pb-2">
              <dt className="muted">Via</dt>
              <dd className="font-mono text-xs">{schemaVia}</dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-4 border-b border-[var(--line)] pb-2">
            <dt className="muted">Query check</dt>
            <dd className="font-medium">{select1 ? "ok" : "failed"}</dd>
          </div>
          {selectError ? (
            <div className="border-b border-[var(--line)] pb-2">
              <dt className="muted">Query detail</dt>
              <dd className="mt-1 font-mono text-xs break-all">{selectError}</dd>
            </div>
          ) : null}
        </dl>

        <p className="muted mt-6 text-center text-xs leading-relaxed">
          {reachable
            ? "You can create a farm account from signup."
            : "Wait a few seconds and refresh this page. If it stays down, tell the operator the Reason code above."}
        </p>

        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <a className="btn btn-primary text-center" href="/signup">
            Back to signup
          </a>
          <a className="btn text-center" href="/shop">
            Public shop
          </a>
        </div>
      </div>
    </div>
  );
}
