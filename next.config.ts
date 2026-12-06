import type { NextConfig } from "next";

// Hosted / production always uses /tmp (writable). Ignore any baked/local DATABASE_URL.
// Plain file path so ensure-pilot-seed (node:sqlite) and Prisma open the same DB.
if (process.env.CURSOR_APP_ID || process.env.NODE_ENV === "production") {
  process.env.DATABASE_URL = "file:/tmp/herd2home.db";
} else if (!process.env.DATABASE_URL?.trim()) {
  process.env.DATABASE_URL = "file:./dev.db";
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
