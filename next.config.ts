import type { NextConfig } from "next";

// Hosted / production always uses /tmp (writable). Ignore any baked/local DATABASE_URL.
// Plain file path so ensure-pilot-seed (node:sqlite) and Prisma open the same DB.
if (process.env.CURSOR_APP_ID || process.env.NODE_ENV === "production") {
  process.env.DATABASE_URL = "file:/tmp/herd2home.db";
} else if (!process.env.DATABASE_URL?.trim()) {
  process.env.DATABASE_URL = "file:./dev.db";
}

/** Exact public host for this app — never sibling *.apps.grok.bot apps. */
const PUBLIC_APP_HOST = "herd-2-home.apps.grok.bot";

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
  // from x-forwarded-host / Host. List only THIS app's exact host — not the
  // whole *.apps.grok.bot namespace (sibling apps are same-site for cookies).
  experimental: {
    serverActions: {
      allowedOrigins: [
        PUBLIC_APP_HOST,
        "localhost:3000",
        "localhost:3010",
        "127.0.0.1:3000",
        "127.0.0.1:3010",
      ],
    },
  },
};

export default nextConfig;
