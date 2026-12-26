import { createHash, randomUUID } from "node:crypto";
import { eq, getTableName, notInArray, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { DB, Executor } from "./index";
import * as s from "./schema";
import { DEFAULT_SETTINGS, type SettingValue } from "@/lib/settings";
import { addDays, financialYear, istDate, istInstant, periodEnd, weekday } from "@/lib/time";
import { computeInvoice } from "@/server/billing";
import { sessionCommission } from "@/server/pt";
import { dietTemplate, workoutTemplate } from "@/server/fitness";

/**
 * Re-dates the DEMO database so the app looks like a working gym on the day this runs.
 * Keeps logins (users, user_sessions), branches, settings and plans. Everything else is
 * deleted and rebuilt. Members linked to a member login are updated in place, not deleted.
 * Run through scripts/demo-reset.ts.
 */

/** Surnames made from the Hindi words for "sample", "example", "story": nobody is meant. */
const LAST = ["Namuna", "Udaharan", "Kalpnik", "Kahaniwala", "Kissawala", "Sampelkar", "Demopuri", "Namunawala"];
const FIRST_M = ["Aarav", "Vivaan", "Aditya", "Arjun", "Rohan", "Kabir", "Ishaan", "Rahul", "Vikas", "Amit", "Saurabh", "Ankit", "Nikhil", "Harsh", "Yash", "Pranav", "Shivam", "Gaurav", "Manish", "Deepak", "Abhishek", "Kunal", "Varun", "Siddharth"];
const FIRST_F = ["Ananya", "Diya", "Priya", "Sneha", "Pooja", "Neha", "Kavya", "Riya", "Shruti", "Aditi", "Megha", "Swati", "Nidhi", "Tanya", "Isha", "Komal", "Shalini", "Anjali"];

/** No operator is listed for the 64xxx series, and it still passes the app's 10-digit check. */
export const DEMO_PHONE_PREFIX = "64000";
/** Phones written by this script and by the original seed (src/db/seed.ts). */
const SEEDED_PHONE = /^(64000|64001|64002|90000|90001|90002)\d{5}$/;

export function targetFingerprint(url: string): string {
  const u = new URL(url);
  const where = `${u.hostname}:${u.port || "5432"}${u.pathname}`;
  // The user name tells apart tenants that share a host; the password is never used.
  return `${where}#${createHash("sha256").update(`${u.username}@${where}`).digest("hex").slice(0, 8)}`;
}

/** Why this database does not look like the demo. Empty = it does. */
export async function demoProblems(db: Executor): Promise<string[]> {
  const problems: string[] = [];
  const users = await db.select({ email: s.users.email, role: s.users.role }).from(s.users);
  if (!users.some((u) => u.email === "owner@fbc.demo")) problems.push("there is no owner@fbc.demo login");
  const real = users.filter((u) => u.role !== "member" && !u.email?.endsWith(".demo")).length;
  if (real) problems.push(`${real} staff login(s) do not use a .demo email address`);
  const [billing] = await db.select().from(s.settings).where(eq(s.settings.key, "billing"));
  if ((billing?.value as { gstin?: string } | undefined)?.gstin !== DEFAULT_SETTINGS.billing.gstin) problems.push("the GSTIN is not the demo placeholder");
  return problems;
}

/** Deleted in this order (children first). */
const WIPED: PgTable[] = [
  s.classBookings, s.classSessions, s.classSlots, s.classTypes, s.ptSessions, s.membershipFreezes, s.payments, s.memberships,
  s.invoiceItems, s.invoices, s.checkIns, s.dayCloses, s.expenses, s.leadActivities, s.leads, s.messageLog, s.aiInteractions,
  s.memberMeasurements, s.memberDocuments, s.fitnessPlans, s.auditLog, s.counters,
];

type Ins<T extends { $inferInsert: unknown }> = T["$inferInsert"];

function prng(text: string) {
  let x = createHash("sha256").update(text).digest().readUInt32LE(0);
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds every new row in memory. Reads only. */
export async function buildDemoPlan(db: Executor, now = new Date()) {
  const today = istDate(now);
  const day = (n: number) => addDays(today, n);
  const rnd = prng(`gym-demo:${today}`);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const clock = (lo: number, hi: number) => `${pad(int(lo, hi))}:${pad(int(0, 59))}`;
  /** An instant on `date` (IST), never later than now. Just after midnight it stays on `date`. */
  const at = (date: string, hhmm: string) => new Date(Math.max(istInstant(date, "00:00").getTime(), Math.min(istInstant(date, hhmm).getTime(), now.getTime() - int(2, 40) * 60000)));

  const users = await db.select().from(s.users);
  const owner = users.find((u) => u.email === "owner@fbc.demo")!;
  const desks = users.filter((u) => u.active && (u.role === "front_desk" || u.role === "manager"));
  const trainers = users.filter((u) => u.active && u.role === "trainer").sort((a, b) => (a.email === "trainer@fbc.demo" ? -1 : b.email === "trainer@fbc.demo" ? 1 : 0));
  if (!owner || !trainers.length || !desks.length) throw new Error("The demo needs the owner, at least one trainer and one desk or manager login.");
  const branches = (await db.select().from(s.branches).orderBy(s.branches.createdAt)).filter((b) => b.active);
  const [main, second = branches[0]] = branches;
  const settingRows = await db.select().from(s.settings);
  const setting = <K extends "gym" | "billing">(k: K) => ({ ...DEFAULT_SETTINGS[k], ...(settingRows.find((r) => r.key === k)?.value as object) }) as SettingValue<K>;
  const billing = setting("billing");
  const codePrefix = setting("gym").codePrefix;

  const plans = await db.select().from(s.plans);
  const plan = (start: string) => {
    const p = plans.find((x) => x.active && x.name.startsWith(start));
    if (!p) throw new Error(`Plan starting "${start}" is missing or inactive (Settings → Plans).`);
    return p;
  };
  const monthly = plan("Monthly");
  const quarterly = plan("Quarterly");
  const half = plan("Half-Yearly");
  const yearly = plan("Yearly");
  const student = plan("Student");
  const locker = plan("Locker");
  const pt = plan("Personal Training");
  type Plan = typeof monthly;

  // ---------- members ----------
  const linkedIds = new Set(users.map((u) => u.memberId).filter((x): x is string => !!x));
  const existing = await db.select().from(s.members).orderBy(s.members.code);
  const kept = existing.filter((m) => linkedIds.has(m.id));
  /** Rows that will be deleted and were neither seeded nor written by this script. */
  const handAdded = existing.filter((m) => !linkedIds.has(m.id) && !SEEDED_PHONE.test(m.phone)).length;

  type Kind = "new" | "regular" | "expiring" | "lapsed";
  /** [kind, count, joined between N and M days ago]. The last 30 days carry the January-style rush. */
  const cohorts: [Kind, number, number, number][] = [
    ["new", 4, 0, 0],
    ["new", 34, 1, 30],
    ["new", 19, 31, 60],
    ["regular", 14, 61, 90],
    ["regular", 34, 91, 200],
    ["expiring", 10, 0, 0],
    ["lapsed", 9, 0, 0],
  ];
  const kinds = cohorts.flatMap(([kind, count, lo, hi]) => Array.from({ length: count }, () => ({ kind, joinedAgo: int(lo, hi) })));
  // The logins come first so the demo member account is a long-standing, healthy one.
  while (kinds.length < kept.length) kinds.push({ kind: "regular", joinedAgo: 120 });
  kinds.sort((a, b) => Number(b.joinedAgo >= 91) - Number(a.joinedAgo >= 91));

  const usedCodes = new Set(kept.map((m) => m.code));
  const usedNames = new Set(kept.map((m) => m.name));
  let codeNo = 0;
  const nextCode = () => {
    let code;
    do code = `${codePrefix}-${pad(++codeNo, 4)}`;
    while (usedCodes.has(code));
    return code;
  };
  const freshName = (female: boolean) => {
    let name;
    do name = `${pick(female ? FIRST_F : FIRST_M)} ${pick(LAST)}`;
    while (usedNames.has(name));
    usedNames.add(name);
    return name;
  };

  type Period = { start: string; end: string };
  type Member = Ins<typeof s.members> & { id: string; kind: Kind; attend: number; evening: boolean; stoppedOn: string | null; periods: Period[] };
  const members: Member[] = kinds.map(({ kind, joinedAgo }, i) => {
    const keep = kept[i];
    const female = keep ? keep.gender === "female" : rnd() < 0.38;
    const age = int(18, 48);
    const birthday = i === 12 || i === 47 ? today.slice(5) : `${pad(int(1, 12))}-${pad(int(1, 28))}`;
    return {
      id: keep?.id ?? randomUUID(),
      code: keep?.code ?? nextCode(),
      name: keep?.name ?? freshName(female),
      phone: keep?.phone ?? `${DEMO_PHONE_PREFIX}${pad(i + 1, 5)}`,
      email: i % 3 === 0 ? `member${i + 1}@example.com` : "",
      gender: female ? "female" : "male",
      dob: `${Number(today.slice(0, 4)) - age}-${birthday === "02-29" ? "02-28" : birthday}`,
      address: `House ${int(1, 300)}, ${pick(["Kalyanpur", "Keshavpuram", "Awas Vikas", "Panki", "Rawatpur", "Kakadeo"])}, Kanpur`,
      emergencyName: `${pick(female ? FIRST_M : FIRST_F)} ${pick(LAST)}`,
      emergencyPhone: `64001${pad(i + 1, 5)}`,
      goal: pick(["fat_loss", "muscle_gain", "general_fitness", "fat_loss", "muscle_gain", "strength"]),
      experience: pick(["beginner", "beginner", "intermediate", "advanced"]),
      dietPref: pick(["veg", "veg", "egg", "non_veg"]),
      heightCm: female ? int(150, 170) : int(162, 186),
      source: pick(["walk_in", "walk_in", "referral", "instagram", "google", "phone"]),
      branchId: keep?.branchId ?? (i % 9 === 8 ? second.id : main.id),
      trainerId: i % 4 === 0 ? trainers[(i / 4) % trainers.length].id : null,
      medicalNotes: i % 17 === 5 ? pick(["Mild lower-back pain: avoid heavy deadlifts for now", "Controlled asthma: keeps inhaler in bag", "Past knee ligament rehab: no jumping"]) : "",
      joinedOn: day(-joinedAgo),
      kind,
      attend: 0.35 + rnd() * 0.5,
      evening: rnd() < 0.55,
      stoppedOn: null,
      periods: [],
    };
  });

  // A few referrals for the referral report.
  members.slice(kept.length).filter((m) => m.kind === "new").slice(0, 5).forEach((m, i) => Object.assign(m, { source: "referral", referredBy: members[i % 2].id }));

  // ---------- memberships, invoices, payments ----------
  type Sale = {
    member: Member; date: string; createdAt: Date; plan: Plan; start: string; membershipId: string;
    discount?: number; partial?: boolean; reg?: boolean; mode?: "cash" | "upi" | "card"; trainerId?: string; commissionPct?: number;
  };
  const sales: Sale[] = [];
  const sell = (member: Member, p: Plan, start: string, paidOn: string, extra: Partial<Sale> = {}) => {
    const date = paidOn > today ? today : paidOn;
    const sale: Sale = { member, date, createdAt: at(date, clock(8, 20)), plan: p, start, membershipId: randomUUID(), ...extra };
    sales.push(sale);
    return sale;
  };
  /** Sells back-to-back periods from `first` until the member is covered up to `until`. */
  const chain = (m: Member, p: Plan, first: string, until: string) => {
    let start = first;
    for (let k = 0; k < 12; k++) {
      const end = periodEnd(start, p);
      sell(m, p, start, k === 0 ? start : addDays(start, -int(0, 3)), { reg: k === 0 && p.registrationFee > 0, discount: k === 0 && rnd() < 0.12 ? Math.round(p.price / 1000) * 100 : 0 });
      m.periods.push({ start, end });
      if (end >= until) return;
      start = addDays(end, 1);
    }
  };
  /** The start date whose period ends on (or just after) `end`. */
  const startFor = (end: string, p: Plan) => {
    let start = addDays(end, -Math.round((p.months + p.bonusMonths) * 30.4 + p.days + p.bonusDays));
    while (periodEnd(start, p) < end) start = addDays(start, 1);
    while (periodEnd(addDays(start, -1), p) >= end) start = addDays(start, -1);
    return start;
  };

  let expiringNo = 0;
  let lapsedNo = 0;
  members.forEach((m, i) => {
    const isKept = i < kept.length;
    if (isKept) return chain(m, i === 0 ? yearly : half, m.joinedOn, day(30));
    if (m.kind === "expiring" || m.kind === "lapsed") {
      const end = m.kind === "expiring" ? day(expiringNo++ % 7) : day(-int(2, 24) - lapsedNo++ % 2);
      const p = lapsedNo % 4 === 3 ? quarterly : monthly;
      const last = startFor(end, p);
      const first = p === monthly ? startFor(addDays(last, -1), p) : last;
      m.joinedOn = first;
      chain(m, p, first, end);
      if (m.kind === "lapsed") m.stoppedOn = addDays(end, -int(0, 6));
      return;
    }
    const p = m.kind === "new" ? pick([monthly, monthly, quarterly, quarterly, half, half, yearly, student]) : pick([monthly, quarterly, quarterly, half, half, yearly]);
    // Regulars stay covered past this week, so "renewals due" is only the expiring group.
    chain(m, p, m.joinedOn, day(8));
  });
  // A few regulars who have stopped coming: the churn-risk list needs something to show.
  members.filter((m, i) => i >= kept.length && m.kind === "regular").slice(3, 8).forEach((m) => (m.stoppedOn = day(-int(16, 28))));

  // Money taken today at the desk, by cash and by UPI (on top of today's new joiners).
  const joinedToday = sales.filter((x) => x.member.joinedOn === today);
  joinedToday.forEach((x, i) => Object.assign(x, { mode: i % 2 ? "cash" : "upi", partial: false }));
  members.filter((m) => m.kind === "regular" && !m.stoppedOn).slice(6, 9).forEach((m, i) => {
    const sale = sell(m, locker, today, today, { mode: i % 2 ? "upi" : "cash" });
    sale.createdAt = at(today, clock(7, 11));
  });
  // Part payments, so there are dues to follow up.
  sales.filter((x) => x.member.kind === "new" && x.date < today && x.date >= day(-40) && x.plan !== monthly).slice(0, 6).forEach((x) => (x.partial = true));

  // Personal training
  const ptSales = members
    .filter((m, i) => i === 0 || (m.kind === "regular" && !m.stoppedOn && i % 6 === 1))
    .slice(0, 8)
    .map((m, k) => {
      const trainer = trainers[k % trainers.length];
      const start = day(-(10 + k * 7));
      m.trainerId = trainer.id;
      return sell(m, pt, start, start, { trainerId: trainer.id, commissionPct: trainer.commissionPct, partial: k === 3 });
    });

  sales.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.getTime() - b.createdAt.getTime());
  const counters = new Map<string, number>();
  const next = (key: string) => {
    const v = (counters.get(key) ?? 0) + 1;
    counters.set(key, v);
    return v;
  };
  const invoices: Ins<typeof s.invoices>[] = [];
  const invoiceItems: Ins<typeof s.invoiceItems>[] = [];
  const memberships: (Ins<typeof s.memberships> & { id: string })[] = [];
  const payments: Ins<typeof s.payments>[] = [];
  for (const x of sales) {
    const p = x.plan;
    const end = periodEnd(x.start, p);
    const discount = x.discount ?? 0;
    const line = { kind: p.category, description: `${p.name} (${x.start} to ${end})`, sac: p.sac, qty: 1, unitPrice: p.price, discount, taxRateBp: p.taxRateBp };
    const lines = x.reg ? [line, { ...line, kind: "registration" as const, description: "Registration / admission fee", unitPrice: p.registrationFee, discount: 0 }] : [line];
    const c = computeInvoice(lines, { inclusive: billing.pricesIncludeTax, gstRegistered: billing.gstRegistered });
    const invoiceId = randomUUID();
    const fy = financialYear(x.date);
    const paid = x.partial ? Math.round(c.total / 20000) * 10000 : c.total;
    invoices.push({ id: invoiceId, number: `${billing.invoicePrefix}/${fy}/${pad(next(`inv:${billing.invoicePrefix}:${fy}`), 4)}`, memberId: x.member.id, branchId: x.member.branchId, date: x.date, subtotal: c.subtotal, discount: c.discount, taxable: c.taxable, cgst: c.cgst, sgst: c.sgst, total: c.total, paid, status: paid >= c.total ? "paid" : "partial", taxInclusive: billing.pricesIncludeTax, gstin: billing.gstin, discountReason: discount ? pick(["Referral offer", "Festive offer", "Student ID"]) : "", createdBy: owner.id, createdAt: x.createdAt });
    c.lines.forEach((l, idx) => invoiceItems.push({ invoiceId, kind: l.kind, refId: idx === 0 ? x.membershipId : null, description: l.description, sac: l.sac ?? "", qty: 1, unitPrice: l.unitPrice, discount: l.discount, taxRateBp: l.taxRateBp, taxable: l.taxable, tax: l.tax, total: l.total }));
    memberships.push({ id: x.membershipId, memberId: x.member.id, planId: p.id, planName: p.name, category: p.category, startDate: x.start, endDate: end, baseEndDate: end, price: p.price - discount, freezeDaysAllowed: p.freezeDays, freezeCountAllowed: p.freezeCount, transferable: p.transferable, invoiceId, trainerId: x.trainerId ?? null, sessionsTotal: p.sessions, commissionPct: x.commissionPct ?? 0, branchId: x.member.branchId, createdBy: owner.id, createdAt: x.createdAt });
    const mode = x.mode ?? pick(["upi", "upi", "upi", "cash", "cash", "card"] as const);
    payments.push({ receiptNo: `${billing.receiptPrefix}/${fy}/${pad(next(`rct:${billing.receiptPrefix}:${fy}`), 5)}`, invoiceId, memberId: x.member.id, branchId: x.member.branchId, amount: paid, mode, reference: mode === "upi" ? `DEMO-UPI-${int(100000, 999999)}` : "", date: x.date, createdBy: pick(desks).id, createdAt: x.createdAt });
  }

  // One frozen membership
  const freezes: Ins<typeof s.membershipFreezes>[] = [];
  const frozen = memberships.find((ms, idx) => idx > 20 && ms.category === "membership" && ms.startDate <= day(-3) && ms.endDate >= day(30) && (ms.freezeDaysAllowed ?? 0) >= 10 && !linkedIds.has(ms.memberId));
  if (frozen) {
    freezes.push({ membershipId: frozen.id, startDate: day(-3), plannedDays: 10, endDate: day(6), reason: "Travelling for a family function (DEMO)", createdBy: owner.id });
    Object.assign(frozen, { endDate: addDays(frozen.endDate, 10), freezeDaysUsed: 10, freezeCountUsed: 1, frozenFrom: day(-3), frozenUntil: day(6) });
  }

  // ---------- check-ins: 90 days of history plus today up to now ----------
  const checkIns: Ins<typeof s.checkIns>[] = [];
  const covered = (m: Member, d: string) => m.periods.some((p) => p.start <= d && p.end >= d) && !(m.id === frozen?.memberId && d >= day(-3));
  const visit = (m: Member, d: string, time: Date) => {
    const out = new Date(time.getTime() + int(45, 105) * 60000);
    checkIns.push({ memberId: m.id, branchId: m.branchId, date: d, at: time, outAt: out <= now ? out : null, method: pick(["qr", "qr", "desk", "biometric"] as const) });
  };
  const hours = (m: Member) => (m.evening ? clock(17, 20) : clock(5, 9));
  for (const m of members) {
    for (let k = -90; k < 0; k++) {
      const d = day(k);
      if (!covered(m, d) || (m.stoppedOn && d > m.stoppedOn)) continue;
      if (rnd() <= m.attend * (weekday(d) === 0 ? 0.25 : 1)) visit(m, d, istInstant(d, hours(m)));
    }
  }
  const comingToday = members.filter((m) => covered(m, today) && !m.stoppedOn && (m.joinedOn === today || rnd() <= m.attend * (weekday(today) === 0 ? 0.4 : 1)));
  // A handful are on the floor right now (inside opening hours); the rest came at their usual time.
  const hourNow = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(now));
  const onFloor = hourNow >= 5 && hourNow < 22 ? 8 : 0;
  comingToday.forEach((m, i) => {
    if (i < onFloor) return visit(m, today, new Date(Math.max(istInstant(today, "05:00").getTime(), now.getTime() - int(4, 75) * 60000)));
    const time = istInstant(today, hours(m));
    if (time <= now) visit(m, today, time);
  });

  // ---------- PT sessions ----------
  const ptSessions: Ins<typeof s.ptSessions>[] = [];
  ptSales.forEach((sale, k) => {
    const ms = memberships.find((x) => x.id === sale.membershipId)!;
    const slot = `${pad(7 + (k % 3))}:00`;
    const evening = `${pad(17 + (k % 3))}:00`;
    let used = 0;
    const add = (date: string, time: string, status: "completed" | "no_show" | "scheduled") => {
      const scheduledAt = istInstant(date, time);
      const done = status === "completed";
      if (done) used++;
      ptSessions.push({ membershipId: ms.id, memberId: ms.memberId, trainerId: sale.trainerId!, scheduledAt, status, completedAt: done ? new Date(Math.min(scheduledAt.getTime() + 3600000, now.getTime())) : null, commission: done ? sessionCommission(sale.plan.price, sale.plan.sessions, sale.commissionPct!) : 0, notes: done ? pick(["Good form today", "Increased load on squats", "Focused on mobility", ""]) : "" });
    };
    for (let d = sale.start; d < today; d = addDays(d, 1)) if ([1, 3, 5].includes(weekday(d)) && used < sale.plan.sessions - 3) add(d, slot, rnd() < 0.1 ? "no_show" : "completed");
    if (k < 6) {
      const time = k % 2 ? evening : slot;
      add(today, time, istInstant(today, time).getTime() + 3600000 <= now.getTime() ? "completed" : "scheduled");
    }
    for (const n of [2, 4, 6]) add(day(n), slot, "scheduled");
    ms.sessionsUsed = used;
  });

  // ---------- classes: every weekday has a morning and an evening slot ----------
  const classTypes = [
    { id: randomUUID(), name: "Zumba", description: "High-energy dance fitness", durationMin: 50, capacity: 25, color: "#db2777" },
    { id: randomUUID(), name: "Yoga", description: "Mobility, breath and recovery", durationMin: 60, capacity: 20, color: "#0d9488" },
    { id: randomUUID(), name: "CrossFit WOD", description: "Workout of the day: metabolic conditioning", durationMin: 50, capacity: 15, color: "#ea580c" },
    { id: randomUUID(), name: "Functional HIIT", description: "Kettlebells, ropes and turf", durationMin: 45, capacity: 8, color: "#4f46e5" },
  ];
  const slotDefs: [number, number[], string, number][] = [
    [0, [1, 3, 5], "07:00", 1],
    [0, [1, 2, 3, 4, 5, 6], "18:30", 1],
    [1, [2, 4, 6, 0], "06:30", 1],
    [2, [1, 3, 5], "19:30", 2],
    [3, [2, 4], "18:00", 2],
    [3, [6, 0], "08:30", 0],
  ];
  const classSlots = slotDefs.flatMap(([ct, days, time, t]) => days.map((wd) => ({ id: randomUUID(), classTypeId: classTypes[ct].id, branchId: main.id, weekday: wd, startTime: time, trainerId: trainers[t % trainers.length].id, capacity: classTypes[ct].capacity })));
  const classSessions: (Ins<typeof s.classSessions> & { id: string })[] = [];
  const classBookings: Ins<typeof s.classBookings>[] = [];
  for (let k = -28; k < 14; k++) {
    const date = day(k);
    for (const slot of classSlots.filter((x) => x.weekday === weekday(date))) {
      const startsAt = istInstant(date, slot.startTime);
      const session = { id: randomUUID(), classTypeId: slot.classTypeId, slotId: slot.id, branchId: slot.branchId, trainerId: slot.trainerId, date, startTime: slot.startTime, startsAt, capacity: slot.capacity };
      classSessions.push(session);
      if (k > 6) continue;
      const pool = members.filter((m) => !linkedIds.has(m.id) && covered(m, date) && !(m.stoppedOn && date > m.stoppedOn));
      const full = slot.capacity === 8 && k >= 0;
      const count = Math.min(pool.length, full ? slot.capacity + 2 : int(4, Math.min(12, slot.capacity - 2)));
      const chosen = new Set<Member>();
      while (chosen.size < count) chosen.add(pick(pool));
      const past = startsAt < now;
      [...chosen].forEach((m, i) => classBookings.push({ sessionId: session.id, memberId: m.id, status: past ? (rnd() < 0.85 ? "attended" : "no_show") : i < slot.capacity ? "booked" : "waitlist", createdAt: new Date(Math.min(startsAt.getTime() - 86400000, now.getTime() - 3600000) + i * 60000) }));
    }
  }

  // ---------- leads ----------
  const leads: (Ins<typeof s.leads> & { id: string })[] = [];
  const leadActivities: Ins<typeof s.leadActivities>[] = [];
  /** [status, count, created between N and M days ago, next follow-up in N days (null = closed)] */
  const funnel: [s.LeadStatus, number, number, number, number | null][] = [
    ["new", 5, 0, 1, 1],
    ["new", 2, 1, 3, 0],
    ["contacted", 3, 2, 6, 0],
    ["contacted", 2, 4, 9, -1],
    ["contacted", 6, 3, 25, 3],
    ["trial", 2, 2, 8, 0],
    ["trial", 3, 2, 10, 2],
    ["negotiation", 4, 5, 20, 2],
    ["won", 16, 3, 88, null],
    ["lost", 9, 10, 88, null],
  ];
  funnel.forEach(([status, count, lo, hi, follow]) => {
    for (let i = 0; i < count; i++) {
      const female = rnd() < 0.4;
      const createdAgo = int(lo, hi);
      const created = at(day(-createdAgo), clock(9, 19));
      const assignedTo = pick(desks).id;
      const id = randomUUID();
      leads.push({ id, name: freshName(female), phone: `64002${pad(leads.length + 1, 5)}`, gender: female ? "female" : "male", source: pick(["walk_in", "walk_in", "instagram", "referral", "google", "phone", "website", "justdial"]), interest: pick([monthly.name, quarterly.name, half.name, yearly.name, pt.name, "Zumba"]), goal: pick(["Lose 8 kg before a wedding", "Build muscle", "Get fit", "Back pain relief", ""]), status, nextFollowUp: follow == null ? null : day(follow === 3 ? int(1, 5) : follow), trialDate: status === "trial" ? day(follow ?? 0) : null, assignedTo, lostReason: status === "lost" ? pick(["Too expensive", "Too far from home", "Joined another gym", "Timing does not suit"]) : "", branchId: main.id, createdAt: created, updatedAt: created });
      if (status !== "new") leadActivities.push({ leadId: id, type: pick(["call", "whatsapp", "visit"]), note: pick(["Interested, asked about timings", "Will visit with a friend", "Asked for student discount", "Shared plan prices on WhatsApp", "Came for a trial, liked the functional zone"]), at: new Date(Math.min(created.getTime() + 86400000, now.getTime())), byUser: assignedTo });
    }
  });

  // ---------- expenses (three months) ----------
  const expenses: Ins<typeof s.expenses>[] = [];
  for (const m of [0, 1, 2]) {
    const spend = (ago: number, category: string, amount: number, mode: string, vendor: string) => expenses.push({ branchId: main.id, date: day(-ago - m * 30), category, amount, mode, vendor, createdBy: owner.id });
    spend(19, "Rent", 3500000, "bank", "Landlord (DEMO)");
    spend(17, "Salaries", 6800000, "bank", "Staff payroll (DEMO)");
    spend(13, "Electricity", int(12000, 18000) * 100, "upi", "Electricity bill (DEMO)");
    spend(7, pick(["Maintenance", "Marketing", "Equipment"]), int(3000, 14000) * 100, "upi", "");
    spend(0, "Housekeeping", int(600, 1500) * 100, "cash", "");
  }

  // ---------- demo member account: progress and plans ----------
  const demo = members[0];
  const measurements: Ins<typeof s.memberMeasurements>[] = [6, 5, 4, 3, 2, 1, 0].map((k) => ({ memberId: demo.id, date: day(-k * 14 - 2), weightG: 80000 + k * 700, bodyFatX10: 200 + k * 8, waistMm: 860 + k * 12, chestMm: 1030 - k * 2, armMm: 357 - k, createdBy: trainers[0].id }));
  const fitnessPlans: Ins<typeof s.fitnessPlans>[] = [
    { memberId: demo.id, kind: "workout", title: "Fat-loss upper/lower (4 days)", content: workoutTemplate({ goal: "fat_loss", experience: "intermediate", daysPerWeek: 4 }), source: "template", status: "active", createdBy: trainers[0].id },
    { memberId: demo.id, kind: "diet", title: "Fat-loss Indian veg diet", content: dietTemplate({ weightKg: 80, heightCm: demo.heightCm ?? null, age: 30, gender: demo.gender ?? "male", goal: "fat_loss", dietPref: "veg" }), source: "template", status: "active", createdBy: trainers[0].id },
  ];

  counters.set("member_code", codeNo);
  const scratch = ["kind", "attend", "evening", "stoppedOn", "periods"];
  const memberRows = members.map((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !scratch.includes(k))) as Ins<typeof s.members> & { id: string });
  return {
    today,
    handAdded,
    todayCheckIns: checkIns.filter((c) => c.date === today).length,
    todayPayments: payments.filter((x) => x.date === today).length,
    keptMembers: memberRows.slice(0, kept.length),
    /** Insert order (parents first). */
    inserts: [
      [s.members, memberRows.slice(kept.length)],
      [s.invoices, invoices],
      [s.invoiceItems, invoiceItems],
      [s.memberships, memberships],
      [s.payments, payments],
      [s.membershipFreezes, freezes],
      [s.checkIns, checkIns],
      [s.ptSessions, ptSessions],
      [s.classTypes, classTypes],
      [s.classSlots, classSlots],
      [s.classSessions, classSessions],
      [s.classBookings, classBookings],
      [s.leads, leads],
      [s.leadActivities, leadActivities],
      [s.expenses, expenses],
      [s.memberMeasurements, measurements],
      [s.fitnessPlans, fitnessPlans],
      [s.counters, [...counters].map(([key, value]) => ({ key, value }))],
      [s.auditLog, [{ action: "seed.demo_reset", entity: "system", details: { day: today, members: memberRows.length } }]],
    ] as [PgTable, object[]][],
  };
}

export type DemoPlan = Awaited<ReturnType<typeof buildDemoPlan>>;

async function count(db: Executor, table: PgTable): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
  return Number(row.n);
}

/** What applying the plan would delete and insert. Reads only. */
export async function describeDemoPlan(db: Executor, plan: DemoPlan) {
  const lines: { table: string; delete: number; insert: number }[] = [];
  const inserting = new Map(plan.inserts.map(([t, rows]) => [t, rows.length]));
  for (const table of WIPED) lines.push({ table: getTableName(table), delete: await count(db, table), insert: inserting.get(table) ?? 0 });
  lines.push({ table: "members", delete: (await count(db, s.members)) - plan.keptMembers.length, insert: inserting.get(s.members) ?? 0 });
  return lines;
}

/** Deletes and rebuilds in one transaction: any error leaves the database as it was. */
export async function applyDemoPlan(db: DB, plan: DemoPlan) {
  await db.transaction(async (tx) => {
    const problems = await demoProblems(tx);
    if (problems.length) throw new Error(`Not the demo database: ${problems.join("; ")}`);
    for (const table of WIPED) await tx.delete(table);
    const keep = new Set(plan.keptMembers.map((m) => m.id));
    await tx.delete(s.members).where(notInArray(s.members.id, [...keep]));
    for (const { id, ...row } of plan.keptMembers) await tx.update(s.members).set({ ...row, deletedAt: null, photo: null, notes: "", referredBy: null }).where(eq(s.members.id, id));
    for (const [table, rows] of plan.inserts) for (let i = 0; i < rows.length; i += 500) await tx.insert(table).values(rows.slice(i, i + 500));
  });
}
