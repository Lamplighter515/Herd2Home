import {
  collectLiveChecks,
  envFlags,
  readBootStatus,
  readRecentRequestErrors,
} from "@/lib/boot-diag";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = {
  title: "Boot diagnostics · Herd 2 Home",
  robots: { index: false, follow: false },
};

export default async function BootDiagPage() {
  const bootStatus = readBootStatus();
  const live = await collectLiveChecks();
  const recentErrors = readRecentRequestErrors(20);
  const payload = {
    temporary: true,
    listenExpectation: {
      host: "0.0.0.0",
      portEnv: process.env.PORT?.trim() || "3000 (default when unset)",
    },
    env: envFlags(),
    bootStatus,
    live,
    recentErrors,
  };

  return (
    <main
      style={{
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        padding: "1.5rem",
        maxWidth: 960,
        margin: "0 auto",
        lineHeight: 1.45,
      }}
    >
      <h1 style={{ fontSize: "1.25rem" }}>Herd 2 Home · temporary boot diagnostics</h1>
      <p style={{ color: "#444" }}>
        Secret-free status for hosted failure diagnosis. JSON also at{" "}
        <a href="/api/boot-diag">/api/boot-diag</a>.
      </p>
      <pre
        style={{
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
          background: "#f6f6f4",
          padding: "1rem",
          borderRadius: 8,
          fontSize: 12,
        }}
      >
        {JSON.stringify(payload, null, 2)}
      </pre>
    </main>
  );
}
