# Demo client: Fit Body Club Arena (FBC Arena), Kanpur

Source: the owner's own website project (read-only reference, `C:\Users\shubh\Shubh_ Active_projects\fbc-arena\src\data\site.ts`, marked "owner-confirmed content") plus public listings (FITPASS). Only public business information is used. Public information is **thin**: no published staff list, branch list, freeze/transfer policy, GSTIN or class timetable was found, so those are **configurable demo defaults**, clearly marked below.

## Known (from the website data)

- **Name**: Fit Body Club Arena ("Fit Body Club", FBC). Tagline "Train to live, live to train."
- **Location**: Keshavpuram, Kalyanpur, Kanpur 208019 (Google Business Profile 4.9 from 77 reviews per the site; a FITPASS listing shows 4.4 / ~71 and hours 05:00-22:30).
- **Hours**: Mon-Sat 5 AM - 11 PM, Sun 7 AM - 1 PM.
- **Owner / head coach**: Vishesh (IFBB Men's Physique athlete, ISSA Level 4 Master Trainer).
- **Zones**: Strength, Weight Training, Functional, CrossFit Arena, Cardio Deck, Zumba Studio, Yoga Studio.
- **Membership plans** (free months are extra):
  - Monthly ₹1,500 (+ ₹300 one-time registration; first month ₹1,800)
  - Quarterly ₹4,500 (registration waived)
  - Half-Yearly ₹7,500 = 6 + 1 month free (registration waived, free diet consultation)
  - Yearly ₹12,999 = 12 + 2 months free (registration waived, priority slot booking, body-composition check-ins)
- **Offers** (Half-Yearly & Yearly only): Couple (HY ₹13,999 / Yearly ₹23,999 per couple), Student 10-20% with ID, Referral (new member HY ₹6,999 / Yearly ₹11,999; existing member +15 days HY / +1 month Yearly).
- **Day pass**: ₹100, credited to membership on joining.
- **Personal training**: ₹20,000 / 90 days; Contest prep from ₹30,000 / 3 months.
- **Store**: supplements and accessories (structure only; products later).

## Not public (demo defaults, editable in Settings)

| Item | Demo default | Why |
|---|---|---|
| GSTIN / registration | blank → "GST not registered" toggle off; demo uses a fictional GSTIN `09AAAAA0000A1Z5` labelled DEMO | No public GSTIN |
| GST rate on services | 5%, price **inclusive** of GST, SAC 999723 | GST 2.0 (22 Sep 2025); confirm with CA |
| Freeze rules | Monthly/Quarterly: no freeze; Half-Yearly 15 days (max 1 freeze); Yearly 30 days (max 2); min 7 days per freeze; ₹0 fee | Typical Indian practice; FBC policy unknown |
| Transfer rule | Allowed for HY/Yearly, ₹500 fee, remaining days move to the new member | Typical; unknown for FBC |
| Classes | Zumba, Yoga, CrossFit, Functional timetable (demo) | Zones exist, timetable not public |
| Staff | Fictional demo staff (owner, manager, front desk, 3 trainers) | No public staff list beyond Vishesh |
| Trainer commission | 50% of PT package value, accrued per completed session | Indian midpoint |
| Branches | 1 real-named branch (Keshavpuram) + 1 fictional "DEMO" branch to show multi-branch | Multi-branch capability |

## Branding used

Name, plans and offers above; colours taken from a neutral dark/energetic palette (configurable). No logo/photos are copied; every member, lead, invoice and payment in the demo is **fictional** (names prefixed in code with `DEMO-` IDs, phones `90000xxxxx`).

The product is **white-label**: every one of these values (name, plans, taxes, rules, branches, templates, colours) is data in Settings, so the same build can be sold to any other gym.
