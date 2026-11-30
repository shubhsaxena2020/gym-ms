# Gym MS — build plan (Phase 2: DEFINING)

Industry-level gym management system for Indian gyms: staff/owner dashboard + member portal. Demo client: Fit Body Club Arena, Kanpur (see `research/CLIENT.md`). Feature priorities: `research/FEATURES.md`.

## 1. Architecture

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js 16 (App Router, React 19, Server Components, Server Actions), TypeScript strict | Latest stable; one deployable; server-rendered pages = fast first paint on cheap Android phones |
| UI | Tailwind CSS v4 + shadcn/ui (Radix primitives), lucide icons, hand-rolled SVG charts | Accessible components, tiny chart JS |
| DB | Postgres. **Production: Supabase** (Mumbai, ap-south-1) via Vercel integration. **Local/demo/tests: PGlite** (in-process Postgres, same migrations) | Free tiers; identical SQL everywhere |
| ORM / migrations | Drizzle ORM + drizzle-kit SQL migrations, embedded into the bundle for PGlite | Typed queries, plain SQL migrations reviewable in git |
| Connection | `POSTGRES_URL` = Supabase **transaction pooler** (:6543) with `prepare: false`, small pool, SSL required; `POSTGRES_URL_NON_POOLING` (direct :5432) for migrations/seed. Idle pools recycled after 5 s (serverless freeze safety) | Serverless-safe; avoids per-request connections |
| Region | Vercel functions in `bom1` (Mumbai) next to Supabase ap-south-1 | ~1-3 ms DB round trips |
| Auth | Own email/phone + password (bcrypt), signed JWT cookie (jose) bound to a DB session row (revocable), 30 s per-instance session cache, login rate limit + lockout | No paid auth; members log in by phone |
| Authorisation | Permission matrix in `lib/permissions.ts`, checked in **every** page, server action and route handler (`requirePage` / `requirePerm`). `proxy.ts` only does an optimistic cookie check | Defence in depth |
| Supabase exposure | **RLS enabled on every table with no policies** so the auto-generated Supabase REST API (anon key) can read nothing; the app connects as the DB owner | Supabase-specific data-leak guard |
| AI | Vercel AI SDK via AI Gateway (`AI_MODEL`), or any OpenAI-compatible endpoint (`AI_BASE_URL` + `AI_API_KEY`). Every feature has a deterministic fallback, so the product works with zero AI credits and says so | Free tiers only |
| Demo mode | No DB env → in-memory PGlite, auto-migrated + seeded with fictional data, yellow banner | Site works before Supabase exists |
| Tenancy | One deployment + database per gym (white-label), many branches per gym. All branding/plans/taxes/rules are settings | Strong data isolation, simple to sell |

### Performance budget (< 1 s navigation)
- Pages are Server Components; each page issues its queries with `Promise.all` (no sequential awaits). Settings + session cached per instance.
- No heavy middleware (cookie presence only). No client data-fetch waterfalls. Client JS limited to forms/interactive widgets.
- Indexes on every foreign key and every filter column (phone, status, dates).
- Measured with Playwright navigation timings (desktop + mobile) in `tests/e2e/perf.spec.ts`; `perf` logs for slow server steps (> 250 ms) in Vercel logs.

## 2. Data model (Postgres, money in **integer paise**, dates as IST `date`)

```
branches(id, name, code, address, phone, gstin, capacity, open_hours, active)
settings(key PK, value jsonb)                       -- gym, billing, rules, whatsapp, ai, security
counters(key PK, value)                             -- atomic: member code, invoice/receipt per FY
users(id, name, email?, phone?, password_hash, role[owner|manager|front_desk|trainer|member],
      branch_id?, member_id?, commission_pct, specialties, active, session_version,
      failed_logins, locked_until, last_login_at)
user_sessions(id, user_id, ip, user_agent, created_at, last_seen_at, revoked_at)
members(id, code, name, phone, email, gender, dob, address, emergency_name, emergency_phone,
        goal, experience, diet_pref, height_cm, source, referred_by, branch_id, trainer_id,
        medical_notes, notes, photo (data URL), joined_on, deleted_at)
member_measurements(id, member_id, date, weight_kg, body_fat_pct, chest, waist, hips, arm, thigh, notes)
member_documents(id, member_id, name, mime, size, data base64, uploaded_by)
plans(id, name, category[membership|pt|addon|class_pack], months, days, bonus_months, bonus_days,
      price, registration_fee, tax_rate_bp, sac, sessions, freeze_days, freeze_count,
      transferable, branch_id?, description, active, sort)
memberships(id, member_id, plan_id, plan_name, category, start_date, end_date, base_end_date,
            status[active|cancelled|transferred|upgraded], price, freeze_days_used, freeze_count_used,
            invoice_id, transferred_from_id, upgraded_from_id, trainer_id, sessions_total,
            sessions_used, commission_pct, branch_id, created_by)
membership_freezes(id, membership_id, start_date, planned_days, end_date, ended_early_on, reason, created_by)
invoices(id, number unique, member_id, branch_id, date, subtotal, discount, taxable, cgst, sgst, igst,
         total, paid, refunded, status[unpaid|partial|paid|cancelled|refunded], tax_inclusive,
         gstin, notes, discount_reason, created_by)
invoice_items(id, invoice_id, kind, ref_id, description, sac, qty, unit_price, discount, tax_rate_bp,
              taxable, tax, total)
payments(id, receipt_no, invoice_id, member_id, branch_id, amount, mode[cash|upi|card|bank|cheque],
         reference, kind[payment|refund], date, note, created_by)
day_closes(id, branch_id, date, totals jsonb, expected_cash, counted_cash, variance, note,
           closed_by, reopened_at)  unique(branch_id, date)
check_ins(id, member_id, branch_id, date, at, out_at, method[qr|desk|biometric|kiosk], by_user,
          override_reason)   unique(member_id, date)
leads(id, name, phone, email, gender, source, interest, status[new|contacted|trial|negotiation|won|lost],
      next_follow_up, trial_date, assigned_to, lost_reason, notes, member_id, branch_id, created_at)
lead_activities(id, lead_id, type[call|whatsapp|visit|note|status], note, at, by_user)
pt_sessions(id, membership_id, member_id, trainer_id, scheduled_at, status[scheduled|completed|no_show|cancelled],
            notes, completed_at, commission)   -- PT packages are memberships with category 'pt'
class_types(id, name, description, duration_min, capacity, color, active)
class_slots(id, class_type_id, branch_id, weekday, start_time, trainer_id, capacity, active)
class_sessions(id, class_type_id, slot_id?, branch_id, trainer_id, starts_at, date, capacity, status)
               unique(slot_id, date)
class_bookings(id, session_id, member_id, status[booked|waitlist|cancelled|attended|no_show], created_at)
               unique(session_id, member_id)
workout_plans / diet_plans(id, member_id, title, goal, content jsonb, source[manual|ai|template],
                           status[draft|active|archived], created_by)
expenses(id, branch_id, date, category, amount, mode, vendor, note, created_by)
message_log(id, member_id?, lead_id?, template, channel, by_user, at)
audit_log(id, at, user_id, user_name, action, entity, entity_id, details jsonb, ip)
ai_interactions(id, feature, model, input_ref, output, decision, latency_ms, user_id, at)
```

Business rules (unit-tested):
- **End date** = start + (months + bonus months) − 1 day, + days + bonus days. Month-end safe: if the start day does not exist in the target month (e.g. 31 Jan + 1 month), the period ends on the last day of the target month.
- **Renewal** starts the day after the current end (or today if already expired).
- **Freeze**: within plan caps (total days, number of freezes, min days per freeze from settings); adds the frozen days to the end date; early unfreeze gives back unused days. Check-in blocked while frozen.
- **Transfer**: only transferable plans; recipient gets the remaining days (today → end) at price 0; source membership ends yesterday, status `transferred`; optional fee invoice.
- **Upgrade**: credit = round(price × remaining days ÷ total days); new plan starts today with the credit as a discount; old membership status `upgraded`.
- **GST**: per line, inclusive → taxable = total ÷ (1 + r); tax split CGST = round(tax/2), SGST = tax − CGST (intra-state). Exclusive → tax on top. Rounding to paise. Unregistered gym → no tax lines, "Bill of supply".
- **Numbers**: `PREFIX/2026-27/0001` per financial year (Apr-Mar, IST), atomic counter (`INSERT … ON CONFLICT DO UPDATE … RETURNING`).
- **Payments** ≤ invoice due; refunds ≤ paid − refunded; both inside a transaction with the invoice row locked. Payments blocked for a branch after its day close (owner can reopen).
- **Check-in**: one per member per IST day (unique index, `ON CONFLICT DO NOTHING`); requires an active, unfrozen membership unless a manager overrides with a reason.
- **Class booking**: session row locked (`FOR UPDATE`), booked count < capacity → booked, else waitlist; cancellation promotes the first waitlisted member. Cut-off (settings) for member self-cancel.
- **PT**: completing a session locks the package; sessions_used < sessions_total; commission = package price ÷ sessions × trainer % (snapshot at sale).
- **Discounts**: front desk max % from settings; above that needs manager/owner; reason required for any discount.

## 3. Roles and permissions

| Capability | Owner | Manager | Front desk | Trainer | Member |
|---|---|---|---|---|---|
| Dashboard | ✓ | ✓ | ✓ (ops only, no revenue) | ✓ (own) | — |
| Members view / create / edit | ✓ | ✓ | ✓ | view | own (portal) |
| Medical notes | ✓ | ✓ | — | ✓ | — |
| Delete member | ✓ | ✓ | — | — | — |
| Sell / renew / freeze | ✓ | ✓ | ✓ | — | — |
| Transfer / upgrade / cancel membership | ✓ | ✓ | — | — | — |
| Invoices + payments | ✓ | ✓ | ✓ (discount ≤ limit) | — | own (view) |
| Refund / void invoice | ✓ | ✓ | — | — | — |
| Day close / reopen | ✓ / ✓ | ✓ / — | ✓ / — | — | — |
| Attendance check-in / override | ✓ / ✓ | ✓ / ✓ | ✓ / — | view | self via QR |
| Leads | ✓ | ✓ | ✓ | — | — |
| PT sell / sessions | ✓ | ✓ | sell | own sessions | own (view) |
| Classes manage / take attendance / book | ✓ | ✓ | book | own classes | book self |
| Workout & diet plans | ✓ | ✓ | — | ✓ | own (view) |
| Expenses | ✓ | ✓ | add | — | — |
| Reports (ops) / finance (P&L, GST, commissions) | ✓ / ✓ | ✓ / ✓ | — | own commission | — |
| WhatsApp lists | ✓ | ✓ | ✓ | — | — |
| AI assistant (ask data) | ✓ | ✓ | — | plan drafts | — |
| Staff & roles | ✓ | ✓ (not owners) | — | — | — |
| Settings (branding, taxes, plans, rules) | ✓ | plans only | — | — | — |
| Audit log | ✓ | — | — | — | — |

## 4. Pages

Staff (`/(staff)` layout with side nav, branch switcher, demo banner):
`/dashboard` · `/members` (+ `/new`, `/[id]` tabs: overview, memberships, billing, attendance, progress, plans, documents, activity) · `/attendance` (desk check-in, live floor, today's log, biometric import) · `/kiosk` (rotating QR for the entrance screen) · `/billing` (invoices, `/new` POS, `/[id]` print, `/day-close`) · `/leads` (pipeline + list, `/[id]`) · `/pt` (packages sold, sessions, trainer view) · `/classes` (week timetable, session roster, types/slots) · `/expenses` · `/reports` · `/messages` (WhatsApp lists) · `/ai` (assistant) · `/staff` · `/settings` (branding, branches, plans, billing & tax, rules, templates, classes, AI) · `/audit` · `/account`.

Public: `/login` (staff email or member phone) · `/enquire` (embeddable enquiry form → lead, rate-limited + honeypot) · `/api/health`.

Member portal (`/m`, mobile-first bottom nav): `/m` (status card, days left, QR, next class, PT left, dues) · `/m/checkin` (QR landing; validates rotating token) · `/m/classes` · `/m/plan` (workout + diet) · `/m/progress` (charts) · `/m/payments` (+ receipt view) · `/m/profile`.

## 5. AI features (drafts only; humans confirm)

| Feature | Model-free fallback (always available) | With AI credits |
|---|---|---|
| Churn risk score 0-100 + reasons | Explainable scoring: days since last visit, visit drop vs member's own 4-week baseline, days to expiry, frozen, dues, unused PT, tenure | Optional narrative summary |
| Renewal / dues / win-back message drafts | Settings templates with placeholders | Personalised draft (no medical data sent) |
| Workout plan draft from goal | Rule-based split (goal × experience × days/week) from an exercise library | Model draft into the same JSON shape, validated with zod |
| Diet plan draft | Mifflin-St Jeor calories → macros → Indian meal templates (veg/egg/non-veg) | Model draft, validated |
| Lead score + next best action | Rules: source, recency, interactions, trial attended, budget fit | Optional rationale |
| "Ask your gym data" | Intent matcher for common questions over the same aggregates | LLM answers using **only** aggregated, non-identifying stats JSON |

Every AI call is logged (`ai_interactions`), names/phones are never sent, and buttons show "AI unavailable — showing template draft" when the provider fails.

## 6. Security & privacy
bcrypt passwords, httpOnly SameSite cookies, revocable sessions, login lockout, rate limits on login/enquiry/check-in, zod validation on every input, CSP and security headers, file upload type/size checks (magic bytes, ≤ 2 MB), medical notes hidden from front desk, audit log without personal data in `details`, RLS on for Supabase, no secrets in the repo.

## 7. Test plan
- **Unit (Vitest, PGlite)**: date math (month ends, leap years, IST), GST split & rounding, invoice numbering under parallel calls, payment/refund limits, freeze caps & early unfreeze, transfer & upgrade math, check-in duplicates under concurrency, class capacity + waitlist under concurrency, PT session limits, permission matrix, churn & lead scoring, plan generators, enquiry validation.
- **E2E (Playwright, desktop + mobile)**: login per role + forbidden pages per role; member create → sell plan → invoice → partial payment → receipt; freeze/unfreeze; QR check-in from member phone; desk check-in duplicate; class booking full → waitlist; lead → follow-up → convert; PT sale → session complete → commission report; expense; reports render; WhatsApp links; settings change reflected; member portal pages; performance timings.
- **CI (GitHub Actions)**: lint, typecheck, unit, migrate + seed a real Postgres 16 service (twice, idempotent), build, e2e against `next start`.
- **Production**: the same e2e suite against the live URL (read-mostly + DEMO-prefixed writes), one green run recorded in `docs/QA.md`.

## 8. Delivery phases
1 Finding ✓ → 2 Defining (this doc) → 3 Build (scaffold → schema → auth → modules → portal → AI) → 4 Testing → 5 Bug hunt → 6 Comparison (`docs/COMPARISON.md`) + gap closing → 7 Re-test. Commit + push after every step.
