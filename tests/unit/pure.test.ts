import { describe, expect, it } from "vitest";
import { addMonthsExclusive, daysBetween, financialYear, istDate, istTime, periodEnd } from "@/lib/time";
import { formatINR, gstLine, parseRupees } from "@/lib/money";
import { computeInvoice } from "@/lib/invoice";
import { rupeesInWords } from "@/components/invoice-doc";
import { fillTemplate, normalizePhone, waLink } from "@/lib/phone";
import { can, PERMISSIONS } from "@/lib/permissions";
import { churnRisk, leadScore } from "@/server/scoring";
import { calorieTargets, DietSchema, dietTemplate, WorkoutSchema, workoutTemplate } from "@/server/fitness";
import { dietToText, textToDiet, textToWorkout, workoutToText } from "@/lib/fitness-text";
import { displayKey, kioskToken, parseBiometricCsv, parseScan, verifyDisplayKey, verifyKioskToken } from "@/server/attendance";
import { sessionCommission } from "@/server/pt";
import { isValidVpa, upiLink } from "@/lib/upi";

describe("membership period math (month ends, leap years, bonus)", () => {
  it.each([
    ["2026-01-15", { months: 1, days: 0 }, "2026-02-14"],
    ["2026-01-31", { months: 1, days: 0 }, "2026-02-28"], // Feb 31 does not exist -> whole of Feb
    ["2028-01-31", { months: 1, days: 0 }, "2028-02-29"], // leap year
    ["2026-01-30", { months: 1, days: 0 }, "2026-02-28"],
    ["2026-03-31", { months: 1, days: 0 }, "2026-04-30"],
    ["2026-12-15", { months: 3, days: 0 }, "2027-03-14"], // crosses year
    ["2026-06-01", { months: 6, days: 0, bonusMonths: 1 }, "2026-12-31"],
    ["2026-11-30", { months: 12, days: 0, bonusMonths: 2 }, "2028-01-29"],
    ["2026-11-30", { months: 0, days: 1 }, "2026-11-30"], // day pass
    ["2026-11-30", { months: 0, days: 90 }, "2027-02-27"],
    ["2026-02-28", { months: 0, days: 1, bonusDays: 1 }, "2026-03-01"],
  ])("start %s + %o ends %s", (start, p, end) => {
    expect(periodEnd(start, p)).toBe(end);
  });
  it("addMonthsExclusive rolls overflow to the next month start", () => {
    expect(addMonthsExclusive("2026-08-31", 1)).toBe("2026-10-01");
    expect(addMonthsExclusive("2026-05-10", -2)).toBe("2026-03-10");
  });
  it("IST date/time at the UTC midnight boundary", () => {
    const d = new Date("2026-11-30T18:45:00Z"); // 00:15 IST next day
    expect(istDate(d)).toBe("2026-12-01");
    expect(istTime(d)).toBe("00:15");
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  });
  it("financial year (April-March)", () => {
    expect(financialYear("2026-03-31")).toBe("2025-26");
    expect(financialYear("2026-04-01")).toBe("2026-27");
  });
});

describe("GST and money", () => {
  it("inclusive 5%: taxable + tax = total and CGST + SGST = tax", () => {
    const l = gstLine(150000, 500, true);
    expect(l.total).toBe(150000);
    expect(l.taxable + l.tax).toBe(150000);
    expect(l.cgst + l.sgst).toBe(l.tax);
    expect(l.taxable).toBe(142857);
  });
  it("exclusive 18% adds tax on top", () => {
    const l = gstLine(100000, 1800, false);
    expect(l).toMatchObject({ taxable: 100000, tax: 18000, cgst: 9000, sgst: 9000, total: 118000 });
  });
  it("odd paise split exactly", () => {
    const l = gstLine(1299900, 500, true);
    expect(l.cgst + l.sgst).toBe(l.tax);
    expect(Math.abs(l.cgst - l.sgst)).toBeLessThanOrEqual(1);
  });
  it("computeInvoice sums lines; unregistered gym charges no GST", () => {
    const lines = [
      { kind: "membership" as const, description: "M", qty: 1, unitPrice: 150000, discount: 15000, taxRateBp: 500 },
      { kind: "registration" as const, description: "R", qty: 1, unitPrice: 30000, discount: 0, taxRateBp: 500 },
    ];
    const c = computeInvoice(lines, { inclusive: true, gstRegistered: true });
    expect(c.total).toBe(165000);
    expect(c.subtotal).toBe(180000);
    expect(c.discount).toBe(15000);
    expect(c.taxable + c.cgst + c.sgst).toBe(c.total);
    const u = computeInvoice(lines, { inclusive: true, gstRegistered: false });
    expect(u.cgst + u.sgst).toBe(0);
    expect(u.total).toBe(165000);
  });
  it("rejects discount above line amount and bad quantities", () => {
    expect(() => computeInvoice([{ kind: "other", description: "x", qty: 1, unitPrice: 100, discount: 101, taxRateBp: 0 }], { inclusive: true, gstRegistered: true })).toThrow();
    expect(() => computeInvoice([{ kind: "other", description: "x", qty: 0, unitPrice: 100, discount: 0, taxRateBp: 0 }], { inclusive: true, gstRegistered: true })).toThrow();
    expect(() => computeInvoice([{ kind: "other", description: "x", qty: 1, unitPrice: -5, discount: 0, taxRateBp: 0 }], { inclusive: true, gstRegistered: true })).toThrow();
  });
  it("parses rupee input safely", () => {
    expect(parseRupees("1,500")).toBe(150000);
    expect(parseRupees("₹ 99.5")).toBe(9950);
    expect(parseRupees("12.345")).toBeNull();
    expect(parseRupees("-5")).toBeNull();
    expect(parseRupees("1e5")).toBeNull();
    expect(formatINR(1299900)).toBe("₹12,999");
  });
  it("amount in words uses lakh/crore", () => {
    expect(rupeesInWords(1299900)).toBe("Twelve Thousand Nine Hundred Ninety Nine Rupees Only");
    expect(rupeesInWords(15000050)).toBe("One Lakh Fifty Thousand Rupees and Fifty Paise Only");
  });
});

describe("phones and WhatsApp", () => {
  it("normalises Indian mobiles", () => {
    expect(normalizePhone("+91 98765-43210")).toBe("9876543210");
    expect(normalizePhone("09876543210")).toBe("9876543210");
    expect(normalizePhone("1234567890")).toBeNull();
    expect(normalizePhone("98765")).toBeNull();
  });
  it("builds wa.me links and fills templates", () => {
    expect(waLink("9876543210", "Hi & bye")).toBe("https://wa.me/919876543210?text=Hi%20%26%20bye");
    expect(fillTemplate("Hi {name}, {unknown}", { name: "Ravi" })).toBe("Hi Ravi, {unknown}");
  });
});

describe("permissions", () => {
  it("front desk cannot refund, see medical notes, reports or settings", () => {
    for (const p of ["billing.refund", "members.medical", "reports.view", "settings.manage", "audit.view", "memberships.transfer"] as const) expect(can("front_desk", p)).toBe(false);
  });
  it("trainer cannot bill; member has portal only", () => {
    expect(can("trainer", "billing.view")).toBe(false);
    expect(can("trainer", "pt.sessions")).toBe(true);
    for (const p of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) expect(can("member", p)).toBe(p === "portal");
  });
  it("only the owner manages settings, audit and reopening days", () => {
    expect(can("manager", "settings.manage")).toBe(false);
    expect(can("manager", "billing.reopen")).toBe(false);
    expect(can("owner", "audit.view")).toBe(true);
  });
});

describe("explainable scoring", () => {
  const base = { daysSinceLastVisit: 1, visitsLast14: 8, visitsPrev28: 16, daysToExpiry: 100, hasRenewal: false, frozen: false, duesPaise: 0, tenureDays: 200, previousMemberships: 0, ptSessionsLeft: 0, ptIdleDays: null };
  it("regular member is low risk", () => {
    expect(churnRisk(base).level).toBe("low");
  });
  it("lapsed, dropping, expiring member is high risk with reasons", () => {
    const r = churnRisk({ ...base, daysSinceLastVisit: 22, visitsLast14: 0, visitsPrev28: 12, daysToExpiry: 5, duesPaise: 50000 });
    expect(r.level).toBe("high");
    expect(r.reasons.join(" ")).toMatch(/No visit for 22 days/);
    expect(r.reasons.join(" ")).toMatch(/ends in 5/);
    expect(r.score).toBeLessThanOrEqual(100);
  });
  it("frozen member is not flagged", () => {
    expect(churnRisk({ ...base, frozen: true, daysSinceLastVisit: 40 }).level).toBe("low");
  });
  it("lead score: fresh referral beats stale cold lead; overdue follow-up penalised", () => {
    const hot = leadScore({ source: "referral", status: "trial", ageDays: 1, activities: 2, followUpOverdueDays: null, trialDate: "2026-12-02", today: "2026-11-30", hasGoal: true });
    const cold = leadScore({ source: "justdial", status: "new", ageDays: 60, activities: 0, followUpOverdueDays: 9, trialDate: null, today: "2026-11-30", hasGoal: false });
    expect(hot.score).toBeGreaterThan(cold.score);
    expect(hot.temperature).toBe("hot");
    expect(cold.nextAction).toMatch(/overdue/);
  });
});

describe("plan generators (AI fallback)", () => {
  it("workout templates validate for every goal/day combination", () => {
    for (const goal of ["fat_loss", "muscle_gain", "general_fitness", "strength", "endurance"] as const)
      for (const d of [3, 4, 5, 6]) for (const e of ["beginner", "intermediate", "advanced"]) expect(WorkoutSchema.safeParse(workoutTemplate({ goal, experience: e, daysPerWeek: d })).success).toBe(true);
  });
  it("diet template follows Mifflin-St Jeor and validates", () => {
    const t = calorieTargets({ weightKg: 80, heightCm: 175, age: 30, gender: "male", goal: "fat_loss" });
    expect(t.calories).toBe(Math.round(((10 * 80 + 6.25 * 175 - 150 + 5) * 1.55 - 450) / 10) * 10);
    for (const pref of ["veg", "egg", "non_veg", "vegan", "jain"]) expect(DietSchema.safeParse(dietTemplate({ weightKg: 70, heightCm: 170, age: 25, gender: "female", goal: "muscle_gain", dietPref: pref })).success).toBe(true);
  });
  it("vegetarian plan never contains meat or egg", () => {
    const txt = JSON.stringify(dietTemplate({ gender: "male", goal: "fat_loss", dietPref: "veg" })).toLowerCase();
    expect(txt).not.toMatch(/chicken|fish|egg/);
  });
  it("plain-text editing round-trips", () => {
    const w = workoutTemplate({ goal: "muscle_gain", experience: "intermediate", daysPerWeek: 4 });
    expect(textToWorkout(workoutToText(w))).toEqual(w);
    const d = dietTemplate({ weightKg: 70, heightCm: 170, age: 25, gender: "male", goal: "fat_loss", dietPref: "egg" });
    expect(textToDiet(dietToText(d))).toEqual(d);
  });
});

describe("attendance helpers", () => {
  it("kiosk tokens rotate and expire after ~3 minutes", () => {
    const b = "00000000-0000-4000-8000-000000000001";
    const t0 = Date.UTC(2026, 10, 30, 5, 0, 30);
    const { token } = kioskToken(b, t0);
    expect(verifyKioskToken(b, token, t0)).toBe(true);
    expect(verifyKioskToken(b, token, t0 + 120_000)).toBe(true);
    expect(verifyKioskToken(b, token, t0 + 200_000)).toBe(false);
    expect(verifyKioskToken("00000000-0000-4000-8000-000000000002", token, t0)).toBe(false);
    expect(verifyKioskToken(b, "x".repeat(22), t0)).toBe(false);
  });
  it("display keys are per branch and tamper-proof", () => {
    const a = "00000000-0000-4000-8000-00000000000a";
    const b = "00000000-0000-4000-8000-00000000000b";
    expect(verifyDisplayKey(a, displayKey(a))).toBe(true);
    expect(verifyDisplayKey(b, displayKey(a))).toBe(false);
    expect(verifyDisplayKey(a, "")).toBe(false);
  });
  it("parses biometric CSV in IST and personal QR scans", () => {
    const rows = parseBiometricCsv("code,time\nfbc-0001,2026-11-30 06:45\nbad line\nFBC-0002;2026-11-30T19:05");
    expect(rows).toHaveLength(2);
    expect(rows[0].code).toBe("FBC-0001");
    expect(rows[0].at.toISOString()).toBe("2026-11-30T01:15:00.000Z");
    expect(parseScan("GMS:FBC-0007")).toBe("FBC-0007");
  });
  it("UPI deep links validate the VPA and amount", () => {
    expect(upiLink({ vpa: "gym@okaxis", payee: "FBC Arena", amountPaise: 250050, note: "FBC/2026-27/0001" })).toBe("upi://pay?pa=gym%40okaxis&pn=FBC+Arena&am=2500.50&cu=INR&tn=FBC%2F2026-27%2F0001");
    expect(upiLink({ vpa: "not a vpa", payee: "x", amountPaise: 100, note: "" })).toBeNull();
    expect(upiLink({ vpa: "gym@okaxis", payee: "x", amountPaise: 0, note: "" })).toBeNull();
    expect(isValidVpa("a@b")).toBe(false);
  });
  it("PT commission per session", () => {
    expect(sessionCommission(2000000, 36, 50)).toBe(27778);
    expect(sessionCommission(100, 0, 50)).toBe(0);
  });
});
