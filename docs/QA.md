# QA log

Phases 4-7 (testing, bug hunt, comparison, re-test). Newest results at the top of each section.

## Test suites

| Suite | Where | What it covers |
|---|---|---|
| `tests/unit/pure.test.ts` | Vitest | Period math (month ends, leap years, bonus months, IST midnight), GST inclusive/exclusive + CGST/SGST split + rounding, invoice math & validation, rupee parsing, amount in words, phone normalisation, wa.me links, permission matrix, churn & lead scoring, plan generators (every goal/day/experience combo validates; veg plans never contain meat/egg), text-editor round trip, kiosk token rotation/expiry/tamper, biometric CSV parsing (IST), PT commission |
| `tests/unit/domain.test.ts` | Vitest + PGlite | Sales with registration/GST/part payment, overpayment refused, discount limit + reason, renewal stacking, 25 parallel invoice numbers, refunds ≤ paid + full refund cancels membership, void rules, day close lock/variance/reopen, freeze caps/min days/past start/early unfreeze/cancel-before-start, monthly not freezable, transfer rules, upgrade credit, 10 parallel check-ins → 1, expired blocked / grace / override, late-night IST check-in date, class capacity + waitlist + promotion + cut-off, membership required, PT session limit with 15 parallel completes, trainer scope, commission |
| `tests/unit/stats.test.ts` | Vitest + PGlite (demo seed) | Dashboard KPIs reconcile with SQL, member status counts/filters/search ranking, SQL-injection string harmless, churn ordering, heatmap shape, report totals = payments, "ask your data" rule answers, no phone numbers in AI input, WhatsApp template fill |
| `tests/unit/postgres.test.ts` | Vitest + **real Postgres 16** (`TEST_DATABASE_URL`) | RLS enabled on every table, 40 parallel invoice numbers unique & gap-free, 20 parallel check-ins → 1 row, last class seat not double-booked (10 parallel), parallel payments never exceed total, parallel PT completions stop at package size |
| `tests/e2e/roles.spec.ts` | Playwright | Health, signed-out redirect, wrong password, login for all 5 roles, forbidden pages per role (desk, trainer, manager), desk sees no medical notes/revenue, staff can't open portal, member can't call staff APIs |
| `tests/e2e/flows.spec.ts` | Playwright | Register → sell Half-Yearly with part payment → GST invoice → collect balance → desk check-in → duplicate; blocked check-in + manager override; freeze/unfreeze; lead → follow-up → convert → POS; member class booking/cancel; entrance QR → phone check-in + tampered token rejected; trainer PT session + commission; trainer plan draft (AI or template); owner reports/CSV/AI/WhatsApp redirect/audit; settings change reflected; invalid input; public enquiry form |
| `tests/e2e/mobile-perf.spec.ts` | Playwright (Pixel 7 + desktop) | Member portal on a phone (all tabs, receipt, no horizontal scroll), staff app via mobile menu, navigation timings |

## Bugs found and fixed

| # | Found by | Bug | Fix |
|---|---|---|---|
| 1 | E2E | Login rate limit was 20 attempts / 10 min **per IP**: members on the gym's shared Wi-Fi would lock each other out | Count only failures per account+IP (10 / 10 min), reset on success; per-IP ceiling 300 |
| 2 | E2E | Success toast lost when the result re-renders the page (Freeze button replaced by Unfreeze) — staff got no confirmation | Toasts raised inside the action wrapper before React commits (ActionForm + InlineAction) |
| 3 | E2E | Manager override after a blocked check-in failed: React resets the form after an action, so the scanned code was gone | Action returns the member id; override submit carries it in a hidden field |
| 4 | Unit | Searching "FBC-0001" listed other members first (digits also matched phone numbers) | Phone search only for digit-only queries; exact code/phone match ranked first (list + picker) |
| 5 | Unit | "When is the gym busiest?" not understood by the no-AI fallback | Matcher handles "busiest" |
| 6 | Review | Seed partial payments rounded to ₹39 instead of ₹100 multiples | Rounding fixed |
| 7 | Review | Avatar initials showed "V(" for names with brackets | Initials use letters only |
| 8 | Review | Enquiry success message shown twice | Single message |
| 9 | Review | Kiosk defaulted to the DEMO branch (alphabetical) | Oldest (main) branch first |
| 10 | Review | AI status probe made a live AI call on page load (slow navigation) | Pages use cached/known status; probe only on real AI use |
| 11 | Bug hunt | Entrance QR screen needed a staff login that expires after 12 h — the gym's screen would go blank daily | Login-free `/display?b=…&k=…` link signed per branch; it can only fetch the rotating QR (no member data); wrong key → 404 |
| 12 | Bug hunt | Refunding/voiding an **upgrade** invoice cancelled the new plan but left the old one "upgraded" — member lost both | Cancelling an upgrade restores the previous plan (original end + net freeze days); unit-tested |
| 14 | Production E2E | In demo mode every serverless instance has its own in-memory database, so a login made on one instance was rejected by another ("Your session has expired") | Demo seed now uses deterministic ids (identical on every instance, unit-tested), class sessions get stable ids per slot+date, and in demo mode only a valid signed session is accepted for the same user id. Verified on production: 60/60 requests accepted across instances. Records created at runtime are still per-instance in demo mode — that goes away with Supabase |
| 13 | Bug hunt | A member could try another member's receipt URL | Already scoped by member id → 404; now covered by an E2E IDOR test |

## Bug-hunt checklist (owner's list)

| Area | How it was attacked | Result |
|---|---|---|
| Wrong roles | Forbidden-page sweep for desk/trainer/manager; members calling staff APIs; server actions all re-check permissions (`requirePerm`); desk can't see medical notes or revenue; trainers only complete their own clients' PT sessions and own classes' attendance | Pass |
| Invalid input | Bad phones, 1-letter names, negative/over-precise rupees, discount > line, future expense dates, bad GSTIN, bad UPI ID, bad colours, SQL-injection string in search, CSV formula injection, oversized/forged uploads (magic bytes) | Rejected with field errors |
| Concurrency | Real Postgres: 40 invoice numbers, 20 check-ins, 10 bookings for 2 seats, 6 payments for 3 dues, 20 PT completes for 12 sessions | Exactly-once / never over limit |
| IST time zone | 23:50 IST check-in lands on the IST date; UTC-midnight boundary; FY boundary 31 Mar/1 Apr; class start times stored with +05:30 | Pass |
| Renewals at month ends | 31 Jan + 1 month, leap-year Feb, 30 Jan, 31 Mar, year rollover, renewal stacking after current end | Pass |
| Freeze math | Caps (days, count), minimum days, past start, early unfreeze returns unused days, cancel-before-start restores allowance, check-in blocked while frozen, transfer blocked while frozen | Pass |
| Refunds | ≤ net paid, reason required, partial then full, full refund cancels memberships, void blocked while money is held, upgrade refund restores the old plan, day-close lock | Pass |

## Performance

| Where | Measurement |
|---|---|
| Local production build (desktop) | Members 451 ms, Billing 195, Check-in 183, Leads 195, Classes 161, Dashboard 164 (click → heading visible, after warm-up) |
| Local production build (Pixel 7) | 347 / 218 / 222 / 178 / 150 / 128 ms |
| Production (Vercel bom1, demo mode, desktop) | Members 340 ms, Billing 239, Check-in 291, Leads 282, Classes 158, Dashboard 152 |
| Production (Pixel 7) | 231 / 273 / 233 / 178 / 111 / 157 ms |

## Test runs (latest)

| Run | Result |
|---|---|
| Unit (Vitest, PGlite + real Postgres 16 in Docker) | **72 / 72 pass** |
| CI — GitHub Actions (lint, typecheck, unit incl. real-Postgres races, migrate+seed twice, build, E2E desktop + mobile against **real Postgres**) | **green**; E2E **29 / 29** |
| E2E local production build | **29 / 29** |
| E2E against production https://gym-ms-iota.vercel.app (demo mode, 2026-11-30 12:40 IST) | **23 / 29**. All 6 failures are create-then-read flows hitting a *different* serverless instance, whose in-memory demo database does not have the new record (404 for a just-created member, new lead missing, settings change not visible), plus cold-start seeding on fresh instances exceeding timeouts. Not reproducible with a shared database (CI + local 29/29). Resolved by attaching Supabase; the full suite will then be re-run on production |
| AI on production | AI Gateway refuses (needs a card on file). Every AI feature falls back as designed: rules answer "ask your data", template drafts for plans/messages, reason shown to the user and logged in AI activity |

## Known limitations / open issues

- Demo mode (no database attached) keeps data per server instance — fine for a click-through demo, not for real use. Attach Supabase.
- AI Gateway needs the owner to add a card in Vercel for free credits; until then rule/template fallbacks are used.
- WhatsApp sending is click-to-chat (staff press send); automatic sending needs the paid WhatsApp Business API.
- No payment gateway (UPI QR + staff recording only); biometric devices via CSV import only.
- GST default 5% (GST 2.0) for gym services must be confirmed by the gym's CA.
