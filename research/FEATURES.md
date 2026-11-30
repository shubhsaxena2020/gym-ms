# Prioritised feature spec (P0 / P1 / P2)

Derived from MARKET.md (competitor modules + owner complaints) and CLIENT.md. **P0 = must ship in this build**, P1 = ship if time allows / partial, P2 = roadmap.

Legend for "why": C = competitors all have it (table stakes), O = fixes an owner complaint, I = Indian-specific need, D = differentiator.

## P0

| # | Module | Scope | Why |
|---|---|---|---|
| 1 | **Members** | Profile (name, phone, email, gender, DOB, address, emergency contact, goal, source, referred-by), photo, body measurements history, medical notes (restricted visibility), documents (ID proof, medical certificate), notes, status chips, search & filters, duplicate-phone warning, soft delete | C |
| 2 | **Plans & memberships** | Plan catalogue (duration months/days + bonus days, price, registration fee, GST rate, freeze allowance, transferable, category membership/PT/add-on/class pack). Sell, renew (starts after current end), freeze/unfreeze (days added to end, caps enforced), transfer (remaining days to another member, fee), upgrade (pro-rata credit), cancel | C, I |
| 3 | **Billing** | GST invoices (inclusive/exclusive, CGST+SGST split, SAC/HSN, GSTIN), financial-year invoice series with atomic numbering, discounts with role limits + reason, partial payments & dues, multiple modes (cash/UPI/card/bank) with UPI ref, receipts, refunds (≤ paid), cancel/void, print view, day close (cash count, variance, lock) | C, I, O |
| 4 | **Attendance** | QR check-in from member's phone (rotating kiosk QR → phone camera → portal), member's personal QR for desk scanner, front-desk check-in by search, one check-in per member per day (race-safe), blocked if membership expired/frozen (override with reason), check-out, live occupancy, biometric CSV import | C, I |
| 5 | **Leads** | Enquiry capture (desk + public embeddable form), pipeline (new → contacted → trial → negotiation → won/lost), follow-ups with due dates, today's follow-up list, lost reasons, convert to member, source tracking | C, O |
| 6 | **Trainers & PT** | PT packages (sessions + validity), sell to member + assign trainer, schedule & complete sessions (no double completion beyond package), commission % per trainer accrued per completed session, trainer's "my clients" | C, I, O |
| 7 | **Classes** | Class types, weekly recurring timetable, generated sessions, booking with capacity + waitlist (race-safe), cancellation cut-off, attendance marking | C |
| 8 | **Staff & roles** | Owner, manager, front desk, trainer, member; permission matrix enforced server-side; add/deactivate staff, reset password | C |
| 9 | **Expenses** | Categories, amount, mode, vendor, branch; feeds P&L | C, I |
| 10 | **Reports** | Revenue (day/month, mode, plan), dues, renewals due, expired-not-renewed, churn risk list, attendance heatmap (weekday × hour), lead funnel & source, trainer commissions, GST summary, expenses & P&L, CSV export | C, O |
| 11 | **WhatsApp** | Click-to-chat (wa.me) templates with placeholders: renewal due, expired, payment due, birthday, inactive, lead follow-up, welcome; lists of who to message today; send logged | I, O |
| 12 | **Settings** | Branding (name, colours, logo text), branches, plans, taxes & invoice prefix, freeze/transfer rules, WhatsApp templates, class types, expense categories, AI switches | C, D |
| 13 | **Audit log** | Logins, money and membership changes, settings, staff changes, AI calls | O |
| 14 | **Member portal** | Login, membership status + days left, QR check-in, personal QR, class booking/cancel, workout & diet plan, progress charts, payment history + receipt view, PT sessions left, change password | C, D |
| 15 | **AI (drafts only)** | Churn-risk score with reasons (explainable, attendance-drift based), renewal-message drafts, workout & diet plan drafts from goals, lead score + next-best-action, "ask your gym data" Q&A over aggregated stats. Owner confirms everything; clear degraded mode with deterministic/template fallbacks when no AI credits | D |
| 16 | **Dashboard** | Today: check-ins, live occupancy, collections, dues, renewals due (7 days), expiring today, follow-ups due, new leads, birthdays; 30-day revenue chart; quick actions | C |
| 17 | **Multi-branch** | Branch on members, check-ins, invoices, expenses, classes; branch filter for owner; staff bound to a branch | D |
| 18 | **Quality** | < 1 s navigation, mobile-first admin, IST everywhere, demo mode, CI | O |

## P1

- Referral tracking with automatic bonus days; couple memberships (linked members).
- Day passes / trial passes sold at desk.
- Product sales (supplements) with stock count.
- Staff salary records; trainer payout sheet export.
- Tally/CSV day-book export.
- Member self-renewal request from portal (staff confirms payment).
- Body-composition check-in reminders.
- Hindi UI.

## P2

- Payment gateway (Razorpay) & UPI AutoPay; WhatsApp Cloud API automation (paid per conversation).
- Native biometric device push (eSSL/ZKTeco ADMS endpoint) and door access control.
- Native mobile apps (the portal is a PWA-friendly responsive web app).
- Marketing campaigns, SMS, email.
- Multi-tenant SaaS billing (one database for many gyms). Today: one deployment + database per gym (white-label), many branches per gym.
