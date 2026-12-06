/**
 * Hosted cold start: ensure Postgres schema + idempotent sample seed once.
 * Also records secret-free request error digests for temporary diagnosis.
 */
import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Always ensure DB on Node production / Cursor hosting; skip noisy local `next dev`.
  if (!process.env.CURSOR_APP_ID && process.env.NODE_ENV !== "production") return;

  const { ensureHostedPilotSeed } = await import("./instrumentation-node");
  ensureHostedPilotSeed();
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  try {
    const digest =
      typeof err === "object" && err !== null && "digest" in err
        ? String((err as { digest?: unknown }).digest)
        : null;
    const { recordRequestError } = await import("@/lib/boot-diag");
    recordRequestError({
      digest,
      message: err instanceof Error ? err.message : String(err),
      path: request.path,
      method: request.method,
      routePath: context.routePath,
      routeType: context.routeType,
      renderSource: context.renderSource,
    });
    console.error(
      "[onRequestError]",
      JSON.stringify({
        digest,
        path: request.path,
        routePath: context.routePath,
        routeType: context.routeType,
        message: err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300),
      }),
    );
  } catch (logErr) {
    console.error("[onRequestError] failed to record", logErr);
  }
};
