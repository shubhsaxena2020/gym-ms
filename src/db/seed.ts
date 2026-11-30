import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import type { DB } from "./index";
import * as s from "./schema";
import { DEFAULT_SETTINGS, type SettingKey } from "@/lib/settings";
import { addDays, financialYear, istInstant, periodEnd, todayIST } from "@/lib/time";
import { computeInvoice } from "@/server/billing";
import { sessionCommission } from "@/server/pt";
import { dietTemplate, workoutTemplate } from "@/server/fitness";

/**
 * DEMO data for Fit Body Club Arena. Everything is fictional: phones are 90000xxxxx, GSTIN is a
 * placeholder, names are invented. Dates are relative to today so the demo always looks live.
 * Idempotent: does nothing if any user exists.
 */

export const DEMO_PASSWORDS = {
  owner: "Owner@2026",
  manager: "Manager@2026",
  front_desk: "Desk@2026",
  trainer: "Trainer@2026",
  member: "Member@2026",
} as const;

function prng(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST_M = ["Aarav", "Vivaan", "Aditya", "Arjun", "Rohan", "Kabir", "Ishaan", "Rahul", "Vikas", "Amit", "Saurabh", "Ankit", "Nikhil", "Harsh", "Yash", "Pranav", "Shivam", "Gaurav", "Manish", "Deepak", "Abhishek", "Kunal", "Varun", "Siddharth"];
const FIRST_F = ["Ananya", "Diya", "Priya", "Sneha", "Pooja", "Neha", "Kavya", "Riya", "Shruti", "Aditi", "Megha", "Swati", "Nidhi", "Tanya", "Isha", "Komal", "Shalini", "Anjali"];
const LAST = ["Sharma", "Verma", "Gupta", "Yadav", "Singh", "Mishra", "Tiwari", "Pandey", "Srivastava", "Agarwal", "Saxena", "Shukla", "Dwivedi", "Tripathi", "Kushwaha", "Rastogi", "Kapoor", "Chauhan", "Rajput", "Awasthi"];

/** Deterministic UUID v4 stream (same ids on every demo instance, so links and sessions work everywhere). */
function uuidStream(seed: number) {
  const r = prng(seed);
  return () => {
    const b = Array.from({ length: 16 }, () => Math.floor(r() * 256));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = b.map((x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
}

/** Wraps db so every seeded row without an id gets the next deterministic id. */
function withDeterministicIds(db: DB, uid: () => string): DB {
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop !== "insert") return Reflect.get(target, prop, receiver);
      return (table: Parameters<DB["insert"]>[0]) => {
        const builder = target.insert(table);
        if (!("id" in table)) return builder;
        const values = builder.values.bind(builder);
        const add = (row: Record<string, unknown>) => ({ id: uid(), ...row });
        (builder as unknown as { values: unknown }).values = (v: Record<string, unknown> | Record<string, unknown>[]) => values((Array.isArray(v) ? v.map(add) : add(v)) as never);
        return builder;
      };
    },
  });
}

async function chunked<T>(rows: T[], size: number, fn: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

export async function seed(rawDb: DB, opts: { today?: string } = {}) {
  const uid = uuidStream(4242);
  const db = withDeterministicIds(rawDb, uid);
  const existing = await db.select({ id: s.users.id }).from(s.users).limit(1);
  if (existing.length) return { skipped: true };
  const today = opts.today ?? todayIST();
  const rnd = prng(20261130);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));

  // ---------- settings ----------
  await db.insert(s.settings).values((Object.keys(DEFAULT_SETTINGS) as SettingKey[]).map((key) => ({ key, value: DEFAULT_SETTINGS[key] }))).onConflictDoNothing();

  // ---------- branches ----------
  // Inserted one by one so the main branch is the oldest (default for kiosk/day close).
  const [main] = await db
    .insert(s.branches)
    .values([
      { name: "Keshavpuram (Main)", code: "KSP", address: "Keshavpuram, Kalyanpur, Kanpur 208019", phone: "9000000100", capacity: 90, openHours: "Mon–Sat 5 AM–11 PM · Sun 7 AM–1 PM", createdAt: new Date(Date.now() - 60_000) },
    ])
    .returning();
  const [second] = await db
    .insert(s.branches)
    .values([
      { name: "DEMO Branch – Kakadeo", code: "KKD", address: "Fictional demo branch, Kakadeo, Kanpur", phone: "9000000200", capacity: 50, openHours: "Mon–Sat 6 AM–10 PM" },
    ])
    .returning();

  // ---------- plans (FBC Arena's published prices) ----------
  const P = await db
    .insert(s.plans)
    .values([
      { name: "Monthly", months: 1, price: 150000, registrationFee: 30000, freezeDays: 0, freezeCount: 0, sort: 1, description: "Full gym & cardio floor, all 7 zones, locker access" },
      { name: "Quarterly", months: 3, price: 450000, freezeDays: 7, freezeCount: 1, sort: 2, description: "Registration waived" },
      { name: "Half-Yearly (6+1 free)", months: 6, bonusMonths: 1, price: 750000, freezeDays: 15, freezeCount: 1, transferable: true, sort: 3, description: "1 month free, free diet consultation" },
      { name: "Yearly (12+2 free)", months: 12, bonusMonths: 2, price: 1299900, freezeDays: 30, freezeCount: 2, transferable: true, sort: 4, description: "2 months free, priority slots, body-composition check-ins" },
      { name: "Couple Half-Yearly", months: 6, bonusMonths: 1, price: 1399900, freezeDays: 15, freezeCount: 1, sort: 5, description: "Price per couple (record one invoice, two members)" },
      { name: "Student Half-Yearly", months: 6, bonusMonths: 1, price: 637500, freezeDays: 15, freezeCount: 1, sort: 6, description: "15% off with valid student ID" },
      { name: "Day pass", days: 1, price: 10000, sort: 7, description: "Credited to membership when joining" },
      { name: "Personal Training – 90 days", category: "pt", days: 90, price: 2000000, sessions: 36, sort: 10, description: "1-on-1 coaching, any goal, 3 sessions/week" },
      { name: "Contest Prep – 3 months", category: "pt", months: 3, price: 3000000, sessions: 48, sort: 11, description: "Competition-grade prep" },
      { name: "Locker (monthly)", category: "addon", months: 1, price: 30000, sort: 20, description: "Personal locker" },
    ])
    .returning();
  const plan = (name: string) => P.find((p) => p.name.startsWith(name))!;

  // ---------- staff ----------
  const hash = async (pw: string) => bcrypt.hash(pw, 10);
  const [hOwner, hMgr, hDesk, hTrainer, hMember] = await Promise.all([hash(DEMO_PASSWORDS.owner), hash(DEMO_PASSWORDS.manager), hash(DEMO_PASSWORDS.front_desk), hash(DEMO_PASSWORDS.trainer), hash(DEMO_PASSWORDS.member)]);
  const staff = await db
    .insert(s.users)
    .values([
      { name: "Vishesh (Owner, DEMO login)", email: "owner@fbc.demo", phone: "9000000001", passwordHash: hOwner, role: "owner" },
      { name: "Neha Kapoor (DEMO)", email: "manager@fbc.demo", phone: "9000000002", passwordHash: hMgr, role: "manager", branchId: null },
      { name: "Rahul Gupta (DEMO)", email: "desk@fbc.demo", phone: "9000000003", passwordHash: hDesk, role: "front_desk", branchId: main.id },
      { name: "Rohit Verma (DEMO)", email: "trainer@fbc.demo", phone: "9000000004", passwordHash: hTrainer, role: "trainer", branchId: main.id, commissionPct: 50, specialties: "Strength, fat loss" },
      { name: "Sana Ali (DEMO)", email: "sana.trainer@fbc.demo", phone: "9000000005", passwordHash: hTrainer, role: "trainer", branchId: main.id, commissionPct: 45, specialties: "Yoga, Zumba, mobility" },
      { name: "Karan Mehta (DEMO)", email: "karan.trainer@fbc.demo", phone: "9000000006", passwordHash: hTrainer, role: "trainer", branchId: main.id, commissionPct: 50, specialties: "CrossFit, functional" },
      { name: "Pooja Desk (DEMO)", email: "desk2@fbc.demo", phone: "9000000007", passwordHash: hDesk, role: "front_desk", branchId: second.id },
    ])
    .returning();
  const owner = staff[0];
  const trainers = staff.filter((u) => u.role === "trainer");

  // ---------- members + memberships + invoices + payments ----------
  const counters = new Map<string, number>();
  const next = (key: string) => {
    const v = (counters.get(key) ?? 0) + 1;
    counters.set(key, v);
    return v;
  };
  const billing = DEFAULT_SETTINGS.billing;
  const invNo = (date: string) => `${billing.invoicePrefix}/${financialYear(date)}/${String(next(`inv:${billing.invoicePrefix}:${financialYear(date)}`)).padStart(4, "0")}`;
  const rctNo = (date: string) => `${billing.receiptPrefix}/${financialYear(date)}/${String(next(`rct:${billing.receiptPrefix}:${financialYear(date)}`)).padStart(5, "0")}`;

  const N = 84;
  const memberRows: (typeof s.members.$inferInsert)[] = [];
  const profile: { attend: number; evening: boolean; churning: boolean }[] = [];
  for (let i = 0; i < N; i++) {
    const female = rnd() < 0.38;
    const name = `${female ? pick(FIRST_F) : pick(FIRST_M)} ${pick(LAST)}`;
    const joinedOn = i === 0 ? addDays(today, -200) : addDays(today, -int(3, 330));
    const age = int(17, 52);
    memberRows.push({
      code: `${DEFAULT_SETTINGS.gym.codePrefix}-${String(i + 1).padStart(4, "0")}`,
      name,
      phone: `90000${String(10001 + i).slice(-5)}`,
      email: i < 30 ? `${name.split(" ")[0].toLowerCase()}${i + 1}@example.com` : "",
      gender: female ? "female" : "male",
      dob: i % 23 === 0 ? `${2026 - age}-${today.slice(5)}` : `${2026 - age}-${String(int(1, 12)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}`,
      address: `${int(1, 300)}, ${pick(["Kalyanpur", "Keshavpuram", "Awas Vikas", "Panki", "Rawatpur", "Kakadeo", "Shastri Nagar"])}, Kanpur`,
      emergencyName: `${pick(FIRST_M)} ${pick(LAST)}`,
      emergencyPhone: `90001${String(10001 + i).slice(-5)}`,
      goal: pick(["fat_loss", "muscle_gain", "general_fitness", "fat_loss", "muscle_gain", "strength"]),
      experience: pick(["beginner", "beginner", "intermediate", "advanced"]),
      dietPref: pick(["veg", "veg", "egg", "non_veg"]),
      heightCm: female ? int(150, 170) : int(162, 186),
      source: pick(["walk_in", "walk_in", "referral", "instagram", "google", "phone"]),
      branchId: i % 9 === 8 ? second.id : main.id,
      trainerId: i % 4 === 0 ? pick(trainers).id : null,
      medicalNotes: i % 11 === 0 ? pick(["Mild lower-back pain — avoid heavy deadlifts for now", "Controlled asthma — keeps inhaler in bag", "Post knee ligament rehab (2025) — no jumping"]) : "",
      joinedOn,
    });
    profile.push({ attend: 0.25 + rnd() * 0.6, evening: rnd() < 0.55, churning: i % 7 === 3 });
  }
  const M = await db.insert(s.members).values(memberRows).returning();
  counters.set("member_code", N);
  // A few referral chains for the referral report.
  for (const [idx, by] of [[7, 0], [14, 0], [21, 3], [28, 3], [35, 0]] as const) await db.execute(sql`update members set referred_by = ${M[by].id}, source = 'referral' where id = ${M[idx].id}`);

  const accessPlans = [plan("Monthly"), plan("Monthly"), plan("Quarterly"), plan("Quarterly"), plan("Half-Yearly"), plan("Half-Yearly"), plan("Yearly"), plan("Student")];
  type Ins<T extends { $inferInsert: unknown }> = T["$inferInsert"];
  const invRows: Ins<typeof s.invoices>[] = [];
  const itemRows: Ins<typeof s.invoiceItems>[] = [];
  const msRows: Ins<typeof s.memberships>[] = [];
  const payRows: Ins<typeof s.payments>[] = [];
  const periods: { memberIdx: number; start: string; end: string }[] = [];

  function sale(memberIdx: number, date: string, p: (typeof P)[number], opts: { start?: string; trainerId?: string | null; discount?: number; payFraction?: number; reg?: boolean }) {
    const m = M[memberIdx];
    const start = opts.start ?? date;
    const end = periodEnd(start, p);
    const discount = opts.discount ?? 0;
    const lines = [{ kind: p.category, description: `${p.name} (${start} to ${end})`, sac: p.sac, qty: 1, unitPrice: p.price, discount, taxRateBp: p.taxRateBp } as const];
    const all = opts.reg && p.registrationFee ? [...lines, { kind: "registration" as const, description: "Registration / admission fee", sac: p.sac, qty: 1, unitPrice: p.registrationFee, discount: 0, taxRateBp: p.taxRateBp }] : [...lines];
    const c = computeInvoice(all, { inclusive: true, gstRegistered: true });
    const invoiceId = uid();
    const msId = uid();
    const payFraction = opts.payFraction ?? 1;
    const paid = payFraction >= 1 ? c.total : Math.round((c.total * payFraction) / 10000) * 10000;
    invRows.push({ id: invoiceId, number: invNo(date), memberId: m.id, branchId: m.branchId, date, subtotal: c.subtotal, discount: c.discount, taxable: c.taxable, cgst: c.cgst, sgst: c.sgst, total: c.total, paid, status: paid >= c.total ? "paid" : paid > 0 ? "partial" : "unpaid", gstin: billing.gstin, discountReason: discount ? pick(["Referral offer", "Festive offer", "Student ID"]) : "", createdBy: owner.id, createdAt: istInstant(date, "10:00") });
    c.lines.forEach((l, idx) => itemRows.push({ invoiceId, kind: l.kind, refId: idx === 0 ? msId : null, description: l.description, sac: l.sac ?? "", qty: 1, unitPrice: l.unitPrice, discount: l.discount, taxRateBp: l.taxRateBp, taxable: l.taxable, tax: l.tax, total: l.total }));
    const trainer = opts.trainerId ? trainers.find((t) => t.id === opts.trainerId) : null;
    msRows.push({ id: msId, memberId: m.id, planId: p.id, planName: p.name, category: p.category, startDate: start, endDate: end, baseEndDate: end, price: p.price - discount, freezeDaysAllowed: p.freezeDays, freezeCountAllowed: p.freezeCount, transferable: p.transferable, invoiceId, trainerId: opts.trainerId ?? null, sessionsTotal: p.sessions, commissionPct: trainer?.commissionPct ?? 0, branchId: m.branchId, createdBy: owner.id, createdAt: istInstant(date, "10:00") });
    if (paid > 0) {
      const mode = pick(["upi", "upi", "upi", "cash", "cash", "card"] as const);
      payRows.push({ receiptNo: rctNo(date), invoiceId, memberId: m.id, branchId: m.branchId, amount: paid, mode, reference: mode === "upi" ? `UPI${int(100000000, 999999999)}` : "", date, createdBy: owner.id, createdAt: istInstant(date, "10:05") });
    }
    return { msId, invoiceId, end, total: c.total, paid };
  }

  for (let i = 0; i < N; i++) {
    let start = M[i].joinedOn;
    let payDate = start;
    let p = i === 0 ? plan("Yearly") : pick(accessPlans);
    for (let k = 0; k < 8; k++) {
      const first = k === 0;
      const discount = first && rnd() < 0.15 ? Math.round(p.price * 0.1) : 0;
      const payFraction = rnd() < 0.08 ? 0.5 : 1;
      const r = sale(i, payDate, p, { start, discount, payFraction, reg: first && p.registrationFee > 0 });
      periods.push({ memberIdx: i, start, end: r.end });
      const renews = i === 0 || (rnd() < 0.72 && !(profile[i].churning && r.end > addDays(today, -20)));
      if (!renews) break;
      start = addDays(r.end, 1);
      // Renewals are usually paid a few days before the current period ends.
      payDate = addDays(start, -int(0, 4));
      if (payDate > today) break;
      if (rnd() < 0.3) p = pick(accessPlans);
    }
  }

  // PT packages for some members
  const ptMembers = [0, 4, 8, 12, 16, 20];
  const ptSales: { memberIdx: number; msId: string; trainerId: string; start: string; price: number; total: number; pct: number }[] = [];
  for (const [k, idx] of ptMembers.entries()) {
    const t = trainers[k % trainers.length];
    const start = addDays(today, -int(5, 70));
    const p = k === 5 ? plan("Contest") : plan("Personal");
    const r = sale(idx, start, p, { trainerId: t.id, payFraction: k === 2 ? 0.5 : 1 });
    ptSales.push({ memberIdx: idx, msId: r.msId, trainerId: t.id, start, price: p.price, total: p.sessions, pct: t.commissionPct });
  }

  // Locker add-on for a few
  for (const idx of [1, 2, 3]) sale(idx, addDays(today, -int(1, 20)), plan("Locker"), {});

  await chunked(invRows, 300, (part) => db.insert(s.invoices).values(part));
  await chunked(itemRows, 300, (part) => db.insert(s.invoiceItems).values(part));
  await chunked(msRows, 300, (part) => db.insert(s.memberships).values(part));
  await chunked(payRows, 300, (part) => db.insert(s.payments).values(part));

  // One frozen membership to show the freeze flow (member 5, if running).
  const frozenIdx = msRows.findIndex((m) => m.memberId === M[5].id && m.startDate! <= today && m.endDate! >= today && (m.freezeCountAllowed ?? 0) > 0);
  if (frozenIdx >= 0) {
    const m = msRows[frozenIdx];
    const fs = addDays(today, -3);
    await db.insert(s.membershipFreezes).values({ membershipId: m.id!, startDate: fs, plannedDays: 10, endDate: addDays(fs, 9), reason: "Travelling for a family wedding (DEMO)", createdBy: owner.id });
    await db.execute(sql`update memberships set end_date = end_date + 10, freeze_days_used = 10, freeze_count_used = 1, frozen_from = ${fs}, frozen_until = ${addDays(fs, 9)} where id = ${m.id!}`);
  }

  // ---------- check-ins (last 60 days, within membership periods) ----------
  const ciRows: Ins<typeof s.checkIns>[] = [];
  const from = addDays(today, -60);
  for (const pr of periods) {
    const prof = profile[pr.memberIdx];
    const m = M[pr.memberIdx];
    for (let d = pr.start < from ? from : pr.start; d <= pr.end && d < today; d = addDays(d, 1)) {
      const wd = new Date(d + "T00:00:00Z").getUTCDay();
      let p = prof.attend * (wd === 0 ? 0.25 : 1);
      if (prof.churning && d > addDays(today, -21)) p *= 0.1;
      if (rnd() > p) continue;
      const h = prof.evening ? int(17, 21) : int(5, 9);
      const at = istInstant(d, `${String(h).padStart(2, "0")}:${String(int(0, 59)).padStart(2, "0")}`);
      ciRows.push({ memberId: m.id, branchId: m.branchId, date: d, at, outAt: new Date(at.getTime() + int(45, 110) * 60000), method: pick(["qr", "qr", "desk", "biometric"] as const) });
    }
  }
  // A few people on the floor right now.
  const nowIst = new Date();
  for (const idx of [1, 2, 6, 9, 10, 13]) {
    if (!periods.some((p) => p.memberIdx === idx && p.start <= today && p.end >= today)) continue;
    ciRows.push({ memberId: M[idx].id, branchId: M[idx].branchId, date: today, at: new Date(nowIst.getTime() - int(5, 80) * 60000), method: "qr" });
  }
  const seen = new Set<string>();
  const uniq = ciRows.filter((c) => {
    const k = `${c.memberId}:${c.date}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  await chunked(uniq, 500, (part) => db.insert(s.checkIns).values(part));

  // ---------- PT sessions ----------
  const ptRows: Ins<typeof s.ptSessions>[] = [];
  const usedBy = new Map<string, number>();
  for (const ps of ptSales) {
    let used = 0;
    for (let d = ps.start; d < today; d = addDays(d, 1)) {
      const wd = new Date(d + "T00:00:00Z").getUTCDay();
      if (![1, 3, 5].includes(wd) || used >= ps.total) continue;
      if (rnd() < 0.1) {
        ptRows.push({ membershipId: ps.msId, memberId: M[ps.memberIdx].id, trainerId: ps.trainerId, scheduledAt: istInstant(d, "07:00"), status: "no_show" });
        continue;
      }
      used++;
      ptRows.push({ membershipId: ps.msId, memberId: M[ps.memberIdx].id, trainerId: ps.trainerId, scheduledAt: istInstant(d, "07:00"), status: "completed", completedAt: istInstant(d, "08:00"), commission: sessionCommission(ps.price, ps.total, ps.pct), notes: pick(["Good form today", "Increased load on squats", "Focused on mobility", ""]) });
    }
    usedBy.set(ps.msId, used);
    for (let k = 1; k <= 3; k++) ptRows.push({ membershipId: ps.msId, memberId: M[ps.memberIdx].id, trainerId: ps.trainerId, scheduledAt: istInstant(addDays(today, k * 2 - 1), "07:00"), status: "scheduled" });
  }
  await chunked(ptRows, 300, (part) => db.insert(s.ptSessions).values(part));
  for (const [msId, used] of usedBy) await db.execute(sql`update memberships set sessions_used = ${used} where id = ${msId}`);

  // ---------- classes ----------
  const CT = await db
    .insert(s.classTypes)
    .values([
      { name: "Zumba", description: "High-energy dance fitness", durationMin: 50, capacity: 25, color: "#db2777" },
      { name: "Yoga", description: "Mobility, breath and recovery", durationMin: 60, capacity: 20, color: "#0d9488" },
      { name: "CrossFit WOD", description: "Workout of the day — metabolic conditioning", durationMin: 50, capacity: 15, color: "#ea580c" },
      { name: "Functional HIIT", description: "Kettlebells, ropes and turf", durationMin: 45, capacity: 6, color: "#4f46e5" },
    ])
    .returning();
  const slotDefs: [number, number[], string, number][] = [
    [0, [1, 3, 5], "07:00", 1],
    [0, [1, 3, 5], "18:30", 1],
    [1, [2, 4, 6], "06:30", 1],
    [2, [1, 3, 5], "19:30", 2],
    [3, [2, 4], "18:00", 2],
    [3, [6], "08:00", 0],
  ];
  const slotRows: Ins<typeof s.classSlots>[] = [];
  for (const [ct, days, time, tIdx] of slotDefs) for (const wd of days) slotRows.push({ classTypeId: CT[ct].id, branchId: main.id, weekday: wd, startTime: time, trainerId: trainers[tIdx].id, capacity: CT[ct].capacity });
  await db.insert(s.classSlots).values(slotRows);
  const { ensureSessions } = await import("@/server/classes");
  await ensureSessions(db, 14, today);
  const sessions = await db.select().from(s.classSessions).where(sql`${s.classSessions.date} >= ${today} and ${s.classSessions.date} <= ${addDays(today, 6)}`);
  const activeIdx = [...new Set(periods.filter((p) => p.start <= today && p.end >= addDays(today, 7)).map((p) => p.memberIdx))];
  const bookRows: Ins<typeof s.classBookings>[] = [];
  for (const sess of sessions) {
    const ct = CT.find((c) => c.id === sess.classTypeId)!;
    const full = ct.name === "Functional HIIT";
    const count = full ? sess.capacity + 2 : int(2, Math.min(10, sess.capacity - 2));
    const chosen = new Set<number>();
    while (chosen.size < Math.min(count, activeIdx.length)) chosen.add(pick(activeIdx));
    [...chosen].forEach((idx, k) => bookRows.push({ sessionId: sess.id, memberId: M[idx].id, status: k < sess.capacity ? "booked" : "waitlist", createdAt: new Date(Date.now() - (count - k) * 60000) }));
  }
  await chunked(bookRows, 300, (part) => db.insert(s.classBookings).values(part).onConflictDoNothing());

  // ---------- leads ----------
  const statuses: s.LeadStatus[] = ["new", "new", "contacted", "contacted", "trial", "negotiation", "won", "lost"];
  const leadRows: Ins<typeof s.leads>[] = [];
  for (let i = 0; i < 46; i++) {
    const female = rnd() < 0.4;
    const status = pick(statuses);
    const created = addDays(today, -int(0, 75));
    leadRows.push({
      name: `${female ? pick(FIRST_F) : pick(FIRST_M)} ${pick(LAST)}`,
      phone: `90002${String(10001 + i).slice(-5)}`,
      gender: female ? "female" : "male",
      source: pick(["walk_in", "walk_in", "instagram", "referral", "google", "phone", "website", "justdial"]),
      interest: pick(["Monthly", "Quarterly", "Half-Yearly (6+1 free)", "Yearly (12+2 free)", "Personal Training – 90 days", "Zumba"]),
      goal: pick(["Lose 8 kg before wedding", "Build muscle", "Get fit", "Back pain relief", "", "Contest prep"]),
      status,
      nextFollowUp: status === "won" || status === "lost" ? null : addDays(today, int(-3, 5)),
      trialDate: status === "trial" ? addDays(today, int(-2, 3)) : null,
      assignedTo: pick([staff[1].id, staff[2].id]),
      lostReason: status === "lost" ? pick(["Too expensive", "Too far from home", "Joined another gym", "Timing doesn't suit"]) : "",
      branchId: main.id,
      createdAt: istInstant(created, "11:00"),
      updatedAt: istInstant(created, "11:00"),
    });
  }
  const L = await db.insert(s.leads).values(leadRows).returning();
  const actRows: Ins<typeof s.leadActivities>[] = [];
  for (const l of L) {
    if (l.status === "new") continue;
    const k = int(1, 3);
    for (let j = 0; j < k; j++) actRows.push({ leadId: l.id, type: pick(["call", "whatsapp", "visit"]), note: pick(["Interested, asked about timings", "Will visit with a friend", "Asked for student discount", "Shared plan prices on WhatsApp", "Came for trial, liked the CrossFit zone"]), at: new Date(l.createdAt.getTime() + (j + 1) * 86400000), byUser: l.assignedTo });
  }
  if (actRows.length) await db.insert(s.leadActivities).values(actRows);

  // ---------- expenses (monthly) ----------
  const expRows: Ins<typeof s.expenses>[] = [];
  for (let mth = 0; mth < 8; mth++) {
    const d = addDays(today.slice(0, 8) + "05", -30 * mth);
    if (d > today) continue;
    expRows.push(
      { branchId: main.id, date: d, category: "Rent", amount: 6000000, mode: "bank", vendor: "Landlord (DEMO)", createdBy: owner.id },
      { branchId: main.id, date: addDays(d, 3), category: "Electricity", amount: int(1500000, 2400000), mode: "upi", vendor: "KESCo (DEMO bill)", createdBy: owner.id },
      { branchId: main.id, date: addDays(d, 1), category: "Salaries", amount: 14500000, mode: "bank", vendor: "Staff payroll", createdBy: owner.id },
      { branchId: main.id, date: addDays(d, int(5, 20)), category: pick(["Maintenance", "Housekeeping", "Marketing", "Equipment", "Water"]), amount: int(150000, 1800000), mode: "cash", vendor: "", createdBy: owner.id },
    );
  }
  await db.insert(s.expenses).values(expRows.filter((e) => e.date! <= today));

  // ---------- demo member account: progress, plans ----------
  const demo = M[0];
  const measures: Ins<typeof s.memberMeasurements>[] = [];
  for (let k = 6; k >= 0; k--) {
    measures.push({ memberId: demo.id, date: addDays(today, -k * 28 - 2), weightG: 86000 - (6 - k) * 1100 + int(-200, 200), bodyFatX10: 260 - (6 - k) * 12, waistMm: 960 - (6 - k) * 18, chestMm: 1020 + (6 - k) * 3, armMm: 345 + (6 - k) * 2, createdBy: trainers[0].id });
  }
  await db.insert(s.memberMeasurements).values(measures);
  const w = workoutTemplate({ goal: "fat_loss", experience: "intermediate", daysPerWeek: 4 });
  const dt = dietTemplate({ weightKg: 79.4, heightCm: demo.heightCm, age: 30, gender: demo.gender, goal: "fat_loss", dietPref: demo.dietPref });
  await db.insert(s.fitnessPlans).values([
    { memberId: demo.id, kind: "workout", title: "Fat-loss upper/lower (4 days)", content: w, source: "template", status: "active", createdBy: trainers[0].id },
    { memberId: demo.id, kind: "diet", title: "Fat-loss Indian veg diet", content: dt, source: "template", status: "active", createdBy: trainers[0].id },
  ]);
  const memberUsers = await db
    .insert(s.users)
    .values([
      { name: demo.name, phone: demo.phone, passwordHash: hMember, role: "member", memberId: demo.id, branchId: demo.branchId },
      { name: M[1].name, phone: M[1].phone, passwordHash: hMember, role: "member", memberId: M[1].id, branchId: M[1].branchId },
      { name: M[3].name, phone: M[3].phone, passwordHash: hMember, role: "member", memberId: M[3].id, branchId: M[3].branchId },
    ])
    .returning({ id: s.users.id });

  // ---------- counters ----------
  await db.insert(s.counters).values([...counters.entries()].map(([key, value]) => ({ key, value }))).onConflictDoUpdate({ target: s.counters.key, set: { value: sql`excluded.value` } });
  await db.insert(s.auditLog).values({ action: "seed.demo", entity: "system", details: { members: N, invoices: invRows.length, checkIns: uniq.length } });
  return { skipped: false, members: N, invoices: invRows.length, checkIns: uniq.length, memberLogins: memberUsers.length };
}
