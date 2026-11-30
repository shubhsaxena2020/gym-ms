# Comparison with leading products (Phase 6)

Compared against **ABC Glofox**, **Mindbody**, **Gymdesk** (global) and **Okfit / FitnessForce-class Indian tools**, using their public feature pages, review-site summaries (Capterra, G2, GetApp, Techjockey) and pricing pages gathered in `research/MARKET.md`. Competitor details are as publicly described; nothing was tested inside their products.

Legend: ✅ has it · ◐ partial · ❌ no · — not applicable

## Feature by feature

| Area | Gym MS (this) | Glofox | Mindbody | Gymdesk | Okfit / Indian tools |
|---|---|---|---|---|---|
| Member profiles, photo, notes, documents | ✅ (+ medical notes restricted by role, magic-byte-checked uploads) | ✅ | ✅ | ✅ | ✅ |
| Body measurements & progress charts | ✅ staff + member portal | ◐ | ◐ | ❌ | ◐ |
| Plans with bonus months, registration fee | ✅ (6+1, 12+2, reg fee once) | ◐ | ◐ | ◐ | ✅ |
| Freeze with caps / early unfreeze | ✅ per-plan days & count, min days, unused days returned | ✅ | ✅ | ✅ | ◐ |
| Transfer & upgrade (pro-rata) | ✅ | ◐ | ◐ | ◐ | ◐ |
| GST invoices (CGST/SGST, SAC, inclusive pricing, bill of supply) | ✅ | ❌ (not India-specific) | ❌ | ❌ | ✅ |
| Partial payments, dues, refunds, void, day close | ✅ (race-safe, cash variance + lock) | ◐ (card-first) | ◐ | ◐ | ◐ |
| Online payment collection | ◐ UPI QR/link on dues (record-only, no gateway) | ✅ integrated | ✅ integrated | ✅ integrated | ✅ gateway |
| QR check-in from member's phone | ✅ rotating entrance QR + login-free display link | ✅ app | ✅ app | ✅ kiosk | ✅ |
| Biometric / door access | ◐ CSV import | ✅ hardware | ✅ | ◐ | ✅ eSSL/Matrix sync |
| Live occupancy & busy-hours heatmap | ✅ | ◐ | ◐ | ❌ | ❌ |
| Leads pipeline, follow-ups, website form | ✅ (+ explainable score & next best action) | ✅ | ✅ | ✅ | ◐ |
| Class timetable, capacity, waitlist auto-promote, cut-off | ✅ | ✅ | ✅ | ✅ | ✅ |
| PT packages, sessions, trainer commission | ✅ per-session accrual at trainer % | ◐ | ✅ payroll add-on | ◐ | ◐ |
| Workout & diet plans | ✅ AI or rule-based drafts, Indian veg/egg/Jain diets | ◐ | ❌ | ◐ | ✅ "AI plans" |
| WhatsApp reminders | ◐ free click-to-chat lists + templates, logged | ❌ (SMS/email/push) | ◐ | ◐ | ✅ automated (paid API) |
| Churn / retention prediction | ✅ explainable score + reasons + suggested action | ◐ | ◐ | ❌ | ❌ |
| "Ask your data" assistant | ✅ AI over aggregates, rule fallback | ❌ | ◐ | ❌ | ❌ |
| Reports: revenue, GST, P&L, funnel, commissions, CSV | ✅ | ✅ | ✅ | ◐ | ◐ |
| Member portal / app | ✅ responsive web app (PWA manifest) | ✅ branded native app (paid) | ✅ consumer app | ✅ | ✅ native |
| Roles & permissions | ✅ 5 roles, matrix shown in-app | ✅ | ✅ | ◐ | ◐ |
| Multi-branch | ✅ branch switcher, per-branch day close & kiosk | ✅ | ✅ | ◐ | ◐ (higher tiers) |
| Audit log | ✅ (money, membership, settings, exports, AI) | ◐ | ◐ | ❌ | ❌ |
| Data export (own data) | ✅ CSV exports incl. member list | ◐ | ◐ | ✅ | ◐ |
| Price | Free tiers (Vercel + Supabase) | ~£80–300/mo, quote | from ~$99/mo + add-ons | ~$75–200/mo | ₹500–3,000/mo + WhatsApp add-ons |

## UX comparison

| Aspect | Observed elsewhere (public reviews) | Gym MS approach |
|---|---|---|
| Phone-first admin | Glofox reviewers: "need a laptop for all major tasks" | Every staff screen is responsive (tested on Pixel 7: no horizontal scroll, mobile menu); desk check-in works one-handed |
| Speed | Complaints about slow, complex screens (Mindbody) | Server-rendered pages, parallel queries; measured 128–451 ms navigations locally |
| Learning curve | "Too many options", bugs (Gym Insight, Gymex) | Short menus by role; front desk sees only what it uses; inline errors in plain English |
| Billing trust | 58% of members had a billing issue (Zenoti survey); hidden fees | Exact GST maths with tests, amount in words, receipts per payment, audit trail, no add-on fees |
| Renewals slipping | Owners juggle WhatsApp, cash and UPI | One WhatsApp list per reason, dues and renewals on the dashboard, UPI QR on dues |
| Silent churn | 53% stop attending without cancelling | Attendance-drift churn score with reasons on the dashboard |

## Gaps found and what was done

| Gap | Importance | Action |
|---|---|---|
| Members can't pay dues themselves | High (Indian gyms run on UPI) | **Closed**: UPI QR + "Pay with UPI app" link for the balance on the member portal and printed invoice when the gym sets its UPI ID (Settings → Billing). Staff still record the payment (no gateway, free). |
| No member-list export (lock-in worry) | Medium | **Closed**: member list CSV (owner/manager), audited, formula-injection safe |
| Referral tracking (FBC runs referral offers) | Medium | **Closed**: "Referred by" on the member form/profile, referral counts on the profile, top-referrers report |
| App feel on phones | Medium | **Closed**: installable PWA (manifest + icon + "Add to home screen" hint in the portal) |
| Automated WhatsApp sending | Medium | **Open (by design)**: needs the paid WhatsApp Business API. Free click-to-chat lists ship today; the template engine is ready for an API later |
| Payment gateway / UPI AutoPay | Medium | **Open (P2)**: free tiers only; UPI QR covers collection, staff confirm |
| Biometric/door hardware sync | Medium | **Open (P2)**: CSV import ships; device push (eSSL ADMS) later |
| Native app store apps | Low | **Open**: PWA instead |
