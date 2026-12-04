# Packaged pilot database

`pilot-seed.sqlite` is a pre-seeded SQLite snapshot shipped with the app so Cursor
hosting can boot without running `prisma db push` / `tsx` seed at runtime.

On hosted start (`CURSOR_APP_ID` set), `scripts/ensure-pilot-seed.mjs` copies this
file to `/tmp/herd2home.db` when missing, then re-hashes
`nathan@herd2home.local` from the `PILOT_PASSWORD` secret.
