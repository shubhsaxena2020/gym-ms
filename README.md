# Gym MS

Gym management system for Indian gyms: a staff/owner dashboard and a mobile member portal. Built for **Fit Body Club Arena, Kanpur** (demo client), fully white-label: name, colours, plans, taxes, rules, branches and message templates are all settings.

- **Live:** https://gym-ms-iota.vercel.app (health: `/api/health`, public enquiry form: `/enquire`)
- **Repo:** https://github.com/shubhsaxena2020/gym-ms
- Research: [research/](research/) · Plan: [docs/PLAN.md](docs/PLAN.md) · QA: [docs/QA.md](docs/QA.md) · Competitor comparison: [docs/COMPARISON.md](docs/COMPARISON.md)

> All data on the live site is **fictional DEMO data** (member codes `FBC-…`, phones `90000xxxxx` or, after a demo reset, `64000xxxxx`; placeholder GSTIN). Do not enter real member data until the owner steps below are done.

## Demo logins

| Role | Login | Password | Lands on |
|---|---|---|---|
| Owner | owner@fbc.demo | Owner@2026 | Dashboard (everything) |
| Manager | manager@fbc.demo | Manager@2026 | Dashboard (no audit log, plans-only settings) |
| Front desk | desk@fbc.demo | Desk@2026 | Dashboard (check-in, members, billing, leads; no revenue, reports or medical notes) |
| Trainer | trainer@fbc.demo | Trainer@2026 | Dashboard (own PT clients, classes, workout/diet plans, own commission) |
| Member | 9000010001 (mobile) | Member@2026 | Member portal `/m` |

Other demo staff (same passwords per role): `sana.trainer@fbc.demo`, `karan.trainer@fbc.demo`, `desk2@fbc.demo` (DEMO branch). Change every password (Staff & roles → Reset password) before real use.

## What's built

**Staff app**
- **Members**: profile, photo (camera capture, resized in-browser), measurements with charts, medical notes (owner/manager/trainer only), documents (JPEG/PNG/WebP/PDF ≤ 2 MB, magic-byte checked), notes, duplicate-phone warning (family override), soft delete, assigned trainer, member-portal login with one-time PIN.
- **Plans & memberships**: months/days + bonus months/days (e.g. 6+1 free), registration fee, per-plan GST rate & SAC, freeze allowance, transferable flag. Sell, renew (stacks after the current end), freeze/unfreeze (caps, minimum days, early unfreeze returns days), transfer (remaining days to another member), upgrade (pro-rata credit), cancel. Month-end safe date math in IST.
- **Billing**: POS with live GST (inclusive/exclusive, CGST+SGST split, unregistered = bill of supply), discounts with reason + front-desk limit, partial payments, dues, UPI reference, receipts, refunds (≤ paid, optional membership cancel), void, printable tax invoice with amount in words, financial-year numbering (`FBC/2026-27/0001`, race-safe), daily cash close with variance note and lock/reopen.
- **Attendance**: rotating entrance QR (`/kiosk`, changes every minute) scanned by the member's phone camera; personal member QR for desk scanners; desk check-in by code/mobile/name; one check-in per member per IST day (race-safe); blocked for expired/frozen with manager override and grace period; check-out; live occupancy; biometric CSV import; weekday × hour heatmap.
- **Leads**: enquiry capture (desk + embeddable public form with honeypot/time-trap/rate limit), pipeline board, follow-ups due, activity log, lost reasons, explainable lead score + next best action, convert to member → POS.
- **Personal training**: PT packages with sessions and trainer, schedule/complete/no-show/cancel, package limits (race-safe), per-session commission at the trainer's % (snapshot at sale), commission reports.
- **Classes**: class types, weekly timetable, sessions auto-generated 2 weeks ahead, capacity + waitlist with automatic promotion, cancellation cut-off, attendance marking by the class trainer.
- **Expenses**, **Reports** (revenue by month/mode/type, plans sold, GST summary, P&L, lead funnel & sources, trainer commissions, busy hours, churn risk, expired-not-renewed; CSV exports with formula-injection protection), **WhatsApp** (free wa.me click-to-chat lists: renewals, expired, dues, not visiting, birthdays; editable templates; every send logged), **Staff & roles** (permission matrix shown in-app), **Settings** (branding, plans, billing/GST, rules, branches, templates, AI switches, expense categories), **Audit log**, branch switcher (multi-branch).

**Member portal** (`/m`, phone-first): membership card with days left, QR check-in, personal code, class booking/waitlist/cancel, workout & diet plan, progress charts, invoices/receipts, change PIN.

**AI (drafts only, owner/trainer confirms)**: churn-risk score with reasons and suggested action (explainable model, always on); lead score + next best action (always on); workout & diet plan drafts (AI via Vercel AI Gateway, else rule-based generator: goal × experience × days, Mifflin-St Jeor calories, Indian veg/egg/non-veg/vegan/Jain meals); WhatsApp message drafts; "ask your gym data" over aggregated, non-identifying stats with a rule-based fallback. Every AI call is logged; names, phones and medical notes are never sent.

## Run locally

```bash
npm install
npm run dev              # http://localhost:3000 — demo mode (in-memory Postgres via PGlite, auto-seeded)
npm test                 # unit tests (Vitest). Add TEST_DATABASE_URL=postgres://… to also run real-Postgres race tests
npm run build && npx next start -p 3217
E2E_BASE_URL=http://localhost:3217 npm run test:e2e   # Playwright, desktop + mobile (local app and database only; the tests write data)
```

With a real Postgres: `DATABASE_URL=postgres://… npm run db:migrate && npm run db:seed` (seed skips if users exist). After changing `src/db/schema.ts`: `npm run db:generate`.

## Re-dating the demo data

`npm run demo:reset` rebuilds the demo data around today (IST). It reads only `DEMO_DATABASE_URL` and refuses any database that does not look like the demo.

```bash
DEMO_DATABASE_URL=postgres://… npm run demo:reset                                      # dry run, changes nothing
DEMO_DATABASE_URL=postgres://… npm run demo:reset -- --apply --confirm=<target it printed>
```

Back up first (`pg_dump -Fc -f demo-backup.dump "<url>"`): `--apply` deletes all members without a login, and all invoices, payments, memberships, attendance, classes, PT sessions, leads, expenses, day closes, measurements, workout/diet plans, messages, documents, AI history and the audit log, then writes new demo rows. Members with a login keep their id, code, name and phone; their other details are replaced. It keeps logins, branches, settings and plans, including any changes visitors made to them.

## Environment variables

| Name | Needed | Purpose |
|---|---|---|
| `AUTH_SECRET` | yes (set in Vercel) | ≥ 32 chars; signs session cookies |
| `POSTGRES_URL` | set by the Supabase integration | Pooled **transaction-mode** URL (port 6543) used by the app (`prepare: false`, SSL) |
| `POSTGRES_URL_NON_POOLING` | set by the Supabase integration | Direct URL (5432) used for migrations/seed |
| `DATABASE_URL` / `MIGRATE_DATABASE_URL` | optional | Override the two above |
| `DB_POOL_MAX` | optional | Connections per server instance (default 5) |
| `SHOW_DEMO_BANNER` | optional | `1` shows the "DEMO DATA" banner on a real database |
| `AI_MODEL` | optional | AI Gateway model id (default `openai/gpt-5-mini`) |
| `AI_GATEWAY_API_KEY` | local only | AI locally; on Vercel the deployment authenticates via OIDC |
| `AI_DISABLED` | optional | `1` forces template/rule fallbacks |
| `PUBLIC_URL` | optional | Base URL encoded in the entrance QR (defaults to the request origin) |

No DB variables = **demo mode** (in-memory, resets on cold start, per server instance — fine for a demo, not for real data).

## Database

- **Live now:** a free **Prisma Postgres** (Singapore, created with `npx create-db`), migrated and seeded with DEMO data and **claimed** into the owner's free Prisma workspace on 3 Dec 2026, so it does not expire. Vercel production uses it through `DATABASE_URL`; `/api/health` reports `"db":"postgres"`. Connection details are in the git-ignored `.env.db`.
- **Optional later move:** Supabase in Mumbai (owner step 1 below). After connecting it, remove `DATABASE_URL` from Vercel so `POSTGRES_URL` is used, migrate, seed and redeploy.

## What the owner must do

See [docs/QA.md → Owner steps](docs/QA.md#owner-steps) for the current status. In short:

1. **(Optional) Move to Supabase** (free plan; the claimed Prisma database already works): Vercel dashboard → project **gym-ms** → **Storage** tab → **Create Database** → **Supabase** → region **Mumbai (ap-south-1)** → plan **Free** → environments: Production, Preview, Development → **Create** / **Connect**. This adds `POSTGRES_URL`, `POSTGRES_URL_NON_POOLING` etc. to the project. Nothing else is needed: the migration, seed, production switch and redeploy are done from this repo (`npm run db:migrate && npm run db:seed`, then `vercel deploy --prod`).
2. **AI (optional)**: Vercel → AI Gateway. Free monthly credits usually need a card on file, which was not added. Until then every AI button shows a clear message and uses templates/rules.
3. **Entrance screen**: on the TV/tablet at the door, open Entrance QR → "Entrance screen link (no login needed)" once and bookmark it. It keeps working without a staff login and shows only the rotating code.
4. **Before real members**: set your GSTIN/legal name and confirm the GST rate with your CA (Settings → Billing & GST; default 5% inclusive, SAC 999723), add your UPI ID (members then see a "Pay by UPI" QR for dues), check plans and freeze/transfer rules. Start from an empty database: `npm run db:migrate`, then `OWNER_NAME=… OWNER_EMAIL=… OWNER_PHONE=… OWNER_PASSWORD=… BRANCH_NAME=… npx tsx scripts/bootstrap.ts` (creates settings, one branch and your owner login; refuses to run if users exist), and remove `SHOW_DEMO_BANNER`.
