# Server assets

Schema and seed no longer ship a SQLite file.

- `prisma/schema.prisma` — Prisma models (PostgreSQL)
- `migrations/*.sql` — additive SQL applied by `scripts/migrate.mjs`
- `scripts/seed-pilot-runtime.mjs` — idempotent sample farms when the DB is empty
- `cursor-app.json` — declares the hosted Cursor Postgres database
