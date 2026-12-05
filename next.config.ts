import type { NextConfig } from "next";

// Hosted / production always uses /tmp (writable). Ignore any baked/local DATABASE_URL.
// connection_limit=1 avoids SQLite "database is locked" during signup writes.
if (process.env.CURSOR_APP_ID || process.env.NODE_ENV === "production") {
  process.env.DATABASE_URL = "file:/tmp/herd2home.db?connection_limit=1";
} else if (!process.env.DATABASE_URL?.trim()) {
  process.env.DATABASE_URL = "file:./dev.db?connection_limit=1";
}

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Keep prisma/tsx available to the Node server (seed/push helpers).
  serverExternalPackages: ["@prisma/client", "prisma"],
  // Hosted apps sit behind a reverse proxy; Origin (public app host) can differ
  // from x-forwarded-host / Host. Without this, Server Actions (signup/login)
  // abort as CSRF ("Invalid Server Actions request") and the form looks broken.
  experimental: {
    serverActions: {
      // Browser Origin host must be listed when the reverse proxy's
      // x-forwarded-host differs. Prefer ** so nested app hosts match.
      allowedOrigins: [
        "herd-2-home.apps.grok.bot",
        "**.apps.grok.bot",
        "*.apps.grok.bot",
        "apps.grok.bot",
      ],
    },
  },
};

export default nextConfig;
