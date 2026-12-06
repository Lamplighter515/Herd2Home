# Herd 2 Home

Indiana pilot SaaS for small farms: **strong herd management** plus a thin processor → freezer → checkout spine, with a **public mobile buyer storefront**.

Multi-tenant farms, multi-species animals/lots, and herd-book lifecycle:

`on farm → reserved share → booked/at locker → hanging → in freezer → sold` (+ dead/culled)

**Herd v1.1** adds class/stage (heifer vs cow), sale flags + path, weight/health/breeding history, meat-withdrawal gating, share roster, animal timeline, tag/EID search, group lot moves, and a light breeding calendar.

**Cost tracking** adds purchase/acquisition price on animals, a farm cost ledger (hay, feed, vet, haul, processing, other), and allocation across animals (equal per head default; also animal-days, weight gain, manual). Animal and lot pages show cost basis; $/lb and margin remain a light stub until yield/sale rollup.

Checkout distinguishes **inspected retail** vs **custom-exempt live shares**, with farm or butcher pickup. Stripe is stubbed (`stripePaymentIntentId` only).

## Stack

- Next.js 16 (App Router) + TypeScript + Tailwind CSS
- Prisma + **PostgreSQL** (hosted Cursor app database; local Postgres for development)
- Cookie session auth for farmers; public shop needs no login

## Database

Hosted deploys declare Postgres via `cursor-app.json` (`"database": "postgres"`). The platform sets `DATABASE_URL` at build and runtime — never hardcode credentials or fall back to `/tmp` SQLite.

Schema lives in additive `migrations/*.sql`, applied by `scripts/migrate.mjs` during `pnpm build` and again at boot (`ensure-pilot-seed`) / lazily via `ensureDbSchema()`. Sample farms seed only when the database has zero farms.

Local development needs a Postgres URL in `.env` (see `.env.example`). SQLite is no longer supported.

## Setup

```bash
pnpm install
cp .env.example .env   # set DATABASE_URL to local Postgres
pnpm db:migrate        # or: pnpm db:push
pnpm db:seed
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) — guests go to the public shop; signed-in farmers go to ops.

### Public buyer storefront

| URL | What |
| --- | --- |
| [/shop](http://localhost:3000/shop) | Discover pilot farms with available product |
| [/shop/hughes-family-farm](http://localhost:3000/shop/hughes-family-farm) | Example farm shop (retail cuts + live shares) |
| [/shop/sugar-creek-livestock](http://localhost:3000/shop/sugar-creek-livestock) | Sugar Creek shop |
| [/shop/white-river-pastures](http://localhost:3000/shop/white-river-pastures) | White River shop |
| [/shop/cart](http://localhost:3000/shop/cart) | Cart (one farm per order) |
| [/shop/checkout](http://localhost:3000/shop/checkout) | Buyer info, pickup choice, submit pending request |

**Sale modes in the shop**

- **Inspected retail** — freezer packages sold by cut/weight; add to cart normally.
- **Custom-exempt live shares** — reserve a quarter / half / whole of a living animal and name owners on the roster. Not sold by the pound.

Pickup is **on-farm** or **butcher/locker** when the farm has a locker on file. Public checkout creates a **pending reservation request** (`DRAFT`) — inventory and share capacity are not held until the farm confirms. Buyers can opt in to **pickup SMS** (phone required when checked).

### SMS pickup reminders

| Piece | Behavior |
| --- | --- |
| Checkout | Phone + SMS opt-in + optional pickup date / window |
| Farmer ops `/checkout` | Mark ready for pickup → send SMS; day-before reminder when date set; status timeline |
| `/sms-templates` | Edit farm-scoped message templates + farm pickup address |
| Twilio | Real send when `TWILIO_*` set; otherwise **queued (dev)** log + timeline |
| STOP | `POST /api/sms/inbound` Twilio webhook → global phone opt-out |
| Cron (optional) | `POST /api/sms/day-before` with `SMS_CRON_SECRET` |

#### Environment variables

```bash
# Required for live SMS (all three). Omit for local stub.
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_FROM_NUMBER=          # E.164, e.g. +15551234567

# Optional
TWILIO_STATUS_CALLBACK_URL=  # Twilio delivery status callback
SMS_CRON_SECRET=             # Required for /api/sms/day-before (fail closed if unset)
PILOT_PASSWORD=              # Required for db:seed / first hosted start (min 10 chars)
```

Point the Twilio number’s inbound webhook at `https://<host>/api/sms/inbound` for STOP handling. Hosted requests require a valid Twilio signature; local/dev may skip.

### Seed farmer login

Set `PILOT_PASSWORD` in `.env`, then run `pnpm db:seed`. The seed creates one farm operator account; use that email/password locally (not advertised in the hosted login UI).

Ops UI: [/login](http://localhost:3000/login) → dashboard, herd, processor, freezer, butchers, checkout (farm-side order list). Seed creates **3 Indiana pilot farms**. Use the farm switcher in the header. Each farm page links to its public shop (`/shop/[slug]`).

## Scripts

| Script        | Description                |
| --- | --- |
| `pnpm dev`    | Start Next.js dev server   |
| `pnpm build`  | Production build + migrate |
| `pnpm start`  | Run production server      |
| `pnpm db:migrate` | Apply `migrations/*.sql` |
| `pnpm db:push`| Push Prisma schema to Postgres |
| `pnpm db:seed`| Seed pilot data            |
| `pnpm db:studio` | Prisma Studio           |
| `pnpm test:persistence` | Empty boot, restart survival, signup/login |

## What’s strong vs stubbed

| Area | Status |
| --- | --- |
| Auth + multi-farm tenancy | Implemented |
| Herd book (edit, class, sale path, weights, health/withdrawal, breeding, timeline, share roster, calendar, group moves) | Implemented (v1.1) |
| Cost / feed ledger + purchase price + allocation methods | Implemented (equal per head default) |
| Public mobile shop (browse, cart, checkout) | Implemented |
| Processor jobs + cut sheets | Thin read UI + seed |
| Freezer inventory | Thin read UI + seed |
| Butcher profiles/pricing | Thin read UI + seed |
| Stripe capture | Stub field only |
| Pickup SMS (Twilio or queued-dev) | Implemented |

## Product notes

Working name is temporary. Indiana is the sole launch geography for compliance copy/defaults. National shipping, SNAP Online, genetics tools, and a two-sided consumer marketplace are out of v1.
