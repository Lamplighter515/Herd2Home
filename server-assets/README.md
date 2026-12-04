# Server-only pilot seed

`pilot-seed.bin` is a pre-seeded SQLite snapshot for Cursor hosting. It is copied
to `/tmp/herd2home.db` at boot; the operator password hash inside is intentionally
unusable until `PILOT_PASSWORD` is applied.

This directory is not under `public/`. HTTP requests to `/server-assets/*` are
blocked in `src/proxy.ts` (404).
