"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app-error]", error.digest ?? null, error.message);
  }, [error]);

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1.5rem",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <div style={{ maxWidth: 420, textAlign: "center" }}>
        <h1 style={{ fontSize: "1.35rem", marginBottom: "0.5rem" }}>Something went wrong</h1>
        <p style={{ color: "#444", marginBottom: "1rem" }}>
          The page hit a server error. Try again, or open the shop while we diagnose.
        </p>
        {error.digest ? (
          <p style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, color: "#666" }}>
            ERROR {error.digest}
          </p>
        ) : null}
        <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", marginTop: "1.25rem" }}>
          <button type="button" onClick={reset}>
            Try again
          </button>
          <a href="/shop">Go to shop</a>
          <a href="/boot-diag">Diagnostics</a>
        </div>
      </div>
    </main>
  );
}
