import type { NextConfig } from "next";

// Do not override DATABASE_URL. Hosted Cursor apps inject Postgres when
// cursor-app.json declares `{ "database": "postgres" }`. Local uses .env.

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
  // Keep prisma/tsx/pglite available to the Node server.
  serverExternalPackages: ["@prisma/client", "prisma", "@electric-sql/pglite", "pg"],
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
