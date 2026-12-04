import type { NextConfig } from "next";

if (!process.env.DATABASE_URL?.trim()) {
  process.env.DATABASE_URL = process.env.CURSOR_APP_ID
    ? "file:/tmp/herd2home.db"
    : "file:./dev.db";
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
};

export default nextConfig;
