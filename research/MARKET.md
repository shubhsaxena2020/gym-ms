# Market survey: gym management software (India + global)

Phase 1 (FINDING). Compiled 2026-11-30 from public vendor pages, review aggregators (Capterra / G2 / GetApp / Techjockey) and tax guides. Vendor prices change often and many figures are vendor-published or reviewer-reported; treat them as indicative, not quotes.

## 1. Global products

| Product | Positioning | Price (indicative) | Notable strengths | Common complaints |
|---|---|---|---|---|
| **Mindbody** | Large multi-service studios/spas; consumer marketplace app | Starter from ~$99/mo (G2), higher tiers much more | Breadth (classes, appointments, retail, marketing), marketplace discovery, 40K+ businesses claimed | Expensive, upsells, complex; G2 3.7/5 (483 reviews), Capterra 4.0 |
| **ABC Glofox** (acquired by ABC Fitness 2022) | Boutique studios; branded member app | Not public; reviewers report ~£80-140 to $110-300+/mo | Branded member app, smooth booking, payments | Hidden fees, mobile admin is limited ("need a laptop for major tasks"), slow support reports, booking-window limits |
| **ABC Fitness (Ignite/Evo)** | Big-box clubs and chains in the US | Enterprise, quote only | Billing at scale, access control, chains | Heavy, enterprise sales cycle, not suited to a single Indian gym |
| **Wodify** | CrossFit / functional boxes | Essentials from ~$79-99/mo | WOD tracking, performance leaderboards, class check-in | Coaching-centric; less suited to big open-floor gyms |
| **Gymdesk** | Small gyms, martial arts, simple all-in-one | ~$75-200/mo by member count, all features in every tier | Simple, transparent pricing, all features included | US-centric payments |
| **GymMaster** (NZ) | Independent gyms, access control | Tiered by members | Door/kiosk access control, member app | Card updater/billing gaps mentioned in reviews |
| **Zenoti (fitness)** | Chains; AI-heavy "growth platform" (launched for fitness Feb 2026) | Enterprise | AI Lead Manager (reply < 90 s), AI Retention Manager watching each member's visit baseline | Enterprise pricing; vendor claims (34% churn reduction) unaudited |
| **PushPress / Zen Planner / WellnessLiving** | Small-to-mid gyms | ~$100-300/mo | Payments, scheduling | Support quality, bugs, "inadequate reporting" (G2/Capterra reviews) |

## 2. Indian products

| Product | Price (indicative) | India-specific features advertised |
|---|---|---|
| **FitnessForce** (Grip Technologies, 2007) | Quote | Membership, auto renewals, dues, attendance, billing, contracts, staff, member portal; enterprise-leaning (used by chains) |
| **MyGymDesk** | from ~₹829/mo billed yearly (Techjockey) | Razorpay, WhatsApp Business automation, biometric devices, GST billing |
| **Okfit** | ₹500-3,000/mo (Lite → Growth), 7-day trial no card | WhatsApp broadcasts + renewal reminders, eSSL/Matrix biometric sync with door access tied to validity, GST invoices, UPI via gateway, member app (book, renew, QR check-in, invoices), "AI" workout/diet plans |
| **Torzil** | Quote | GST invoicing, UPI AutoPay, renewal reminders via Meta WhatsApp Cloud API, biometric |
| **GymSmart** | from ~₹9,999 (one-time/yr) excl. GST | WhatsApp renewal reminders, invoices, UPI links, GST receipts |
| **FitGymSoftware** | from ~₹4,999 excl. GST; WhatsApp is a paid add-on | Biometric access control, WhatsApp integration |
| **Gymshim / Gymforce / Fitlyn / FitFaat / Easy Gym Software** | ₹-hundreds to low-thousands/mo | Similar checklists: members, renewals, WhatsApp/SMS, biometric, GST |
| **Cult.fit style consumer apps** | Consumer side | Class booking, check-in by QR, progress, diet; sets member UX expectations (polished mobile, instant booking) |

Observation: Indian products compete on price (₹500-3,000/month) and on WhatsApp + biometric + GST. Few publish real AI beyond "AI diet plans". Most charge extra for WhatsApp API messages (Meta conversation fees).

## 3. What owners complain about (themes across reviews)

1. **Support** is slow or unhelpful, especially for billing corrections (Zen Planner, PushPress, Glofox reviews).
2. **Cost and upsells**: paid add-ons for WhatsApp, apps, extra branches, extra staff logins; hidden fees.
3. **Complexity / learning curve**, too many options, bugs (Gymex, Gym Insight, PushPress).
4. **Weak reporting** ("inadequate reporting"), exports into spreadsheets for basic questions.
5. **Mobile admin is limited** — owners want to run the gym from a phone.
6. **Renewals slip through** without follow-up; juggling WhatsApp, cash and UPI separately (Okfit's own framing of Indian owner pain).
7. **Members silently stop coming**: Zenoti's 2026 survey says 53% of members stopped attending without cancelling, so attendance-drop detection is the key retention signal.
8. **Billing mistakes** erode trust (Zenoti survey: 58% of members experienced a billing issue).
9. **Trainer commission disputes**: mismatched PT splits are a top source of trainer resentment and turnover (Gymdesk guide).

## 4. Indian specifics that shape the product

- **GST**: gym / health-club / fitness services are SAC **999723**. Under the GST 2.0 rate rationalisation (56th GST Council, effective **22 Sep 2025**) secondary guides report the rate moved from 18% to **5% without input tax credit**; older pages still say 18%. Equipment (HSN 9506) stays 18%; supplements vary (often 18%). **Decision: tax rate is a per-plan/per-item setting, default 5% for services and 18% for products, with a note to confirm with the gym's CA.** Intra-state supply = CGST + SGST split; inter-state (rare for a gym) = IGST. Prices are commonly quoted tax-inclusive to members, so "price includes GST" must be a setting. Unregistered small gyms (below threshold) issue a plain receipt / bill of supply with no GST.
- **Payments**: cash and UPI dominate; card and bank transfer less so. Partial payments and dues ("₹2,000 now, rest next week") are normal. The system should *record* payments (mode + UPI reference) rather than process them; gateways (Razorpay etc.) can be added later.
- **WhatsApp-first** communication. Free route: `https://wa.me/<91number>?text=<encoded>` click-to-chat opened by staff — zero API cost, no Meta approval. Paid Cloud API automation is P2.
- **Attendance**: biometric devices (eSSL, Matrix, ZKTeco) are common at the door; QR check-in from the member's phone is the modern, hardware-free option. Need an import path for biometric logs (CSV) and a front-desk manual check-in.
- **Membership rules**: plans of 1/3/6/12 months with **bonus months** ("6 + 1 free"), one-time **registration/admission fee**, **freeze** (pause for travel/illness, usually capped days per plan, sometimes a fee), **transfer** to another person (often with a fee), **upgrade** (pay the difference pro-rata), couple/student/referral offers, day passes.
- **PT packages**: sold separately (e.g. ₹20,000 / 90 days), trainer gets a commission (40-60% common in Indian postings, 50% typical midpoint), sometimes per-session.
- **Walk-in leads**: most enquiries are walk-ins, phone calls, Instagram and referrals; trial sessions; follow-up by call/WhatsApp; lost reasons ("too expensive", "too far").
- **Diet plans** are expected (vegetarian / eggetarian / non-veg, Indian foods).
- **Time zone** is IST (UTC+5:30, no DST); financial year April-March for invoice series.
- **Data protection**: DPDP Act 2023 — medical notes and photos are personal data; collect only what's needed, restrict who sees medical notes, keep an audit trail.

## 5. Implications (the gap we can fill)

A product that is **cheap to run (free tiers)**, **owner-friendly on a phone**, has **honest built-in reporting**, **free WhatsApp click-to-chat** for renewals/dues/birthdays, **explainable churn-risk** based on attendance drift, **correct Indian billing** (GST split, inclusive pricing, partial payments, refunds, day close), and **transparent trainer commissions** — without paid add-ons for basics.

## Sources

- Gymdesk: Best gym management software 2026 — https://gymdesk.com/blog/best-gym-management-software ; cost guide https://gymdesk.com/blog/gym-management-software-cost ; paying trainers https://gymdesk.com/blog/how-to-pay-personal-trainers
- Mindbody vs Glofox (vendor) — https://www.mindbodyonline.com/business/education/blog/2026-studio-software-comparison-mindbody-vs-glofox
- G2 comparisons — https://www.g2.com/compare/gymdesk-vs-mindbody-vs-abc-glofox , https://www.g2.com/compare/mindbody-vs-wodify
- Capterra: Mindbody vs Wodify https://www.capterra.com/compare/40229-159663/MINDBODY-vs-Wodify ; Glofox https://capterra.com/p/136861/Glofox/ ; GymMaster reviews https://www.capterra.com/p/57469/GymMaster/reviews/?page=2 ; Zen Planner reviews https://www.capterra.com/p/134351/Zen-Planner/reviews/?page=5
- GetApp Glofox reviews — https://www.getapp.com/recreation-wellness-software/a/glofox/reviews/page-2/
- G2 PushPress reviews — https://www.g2.com/products/PushPress/reviews
- Zenoti AI for gyms + 2026 survey — https://www.zenoti.com/ai-for-gyms-and-health-clubs , press https://www.zenoti.com/en-uk/press/zenoti-brings-its-ai-powered-growth-platform-to-fitness-accelerating-growth-for-gyms-and-clubs
- Indian vendors — https://okfit.in/blog/okfit-vs-gymforce-facts , https://www.techjockey.com/detail/mygymdesk , https://www.techjockey.com/detail/gymsmart , https://www.techjockey.com/detail/fitgymsoftware , https://www.capterra.in/software/128172/fitnessforce , https://www.capterra.in/software/1239230/Torzil-Gym-Fitness-Studio-Management-Software
- GST on gyms — https://taxclue.in/guide/gst-on-gym , https://busy.in/gst-rates/gym/ , https://www.indiafilings.com/learn/gst-rate-for-beauty-parlour-gyms-and-healthcare-services
- PT commission in India (job postings) — https://www.simplyhired.co.in/job/fczH4GakV7T0UlP4VraDyp9JrV0nSTjKoNN6VFK0kfgWEd5XimSD6A
