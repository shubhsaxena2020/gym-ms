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
