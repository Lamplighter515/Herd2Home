# Server-only assets

No pre-populated databases are shipped here. Hosted boot uses
`prisma/schema.prisma` plus `scripts/seed-pilot-runtime.mjs` to build
`/tmp/herd2home.db` at runtime.

HTTP requests under `/server-assets/*` are blocked in `src/proxy.ts`.
