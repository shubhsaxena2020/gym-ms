import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/schema";
import { addDays, todayIST } from "@/lib/time";
import { closeDay, createSale, daySummary, nextInvoiceNumber, recordPayment, refundInvoice, reopenDay, voidInvoice } from "@/server/billing";
import { freezeMembership, memberStatus, remainingCredit, renewalStart, transferMembership, unfreezeMembership } from "@/server/memberships";
import { checkIn } from "@/server/attendance";
import { bookClass, cancelBooking } from "@/server/classes";
import { completePtSession } from "@/server/pt";
import { billing, fixture } from "./helpers";

type F = Awaited<ReturnType<typeof fixture>>;
let f: F;
const today = todayIST();
const sell = (memberId: string, planId: string, extra: Partial<Parameters<typeof createSale>[1]> = {}) =>
  createSale(f.db, { memberId, branchId: f.branch.id, userId: f.owner.id, items: [{ planId, discount: 0 }], includeRegistration: false, discountReason: "", notes: "", payment: null, maxDiscountPct: null, ...extra }, billing);

beforeAll(async () => {
  f = await fixture();
});

describe("sales, invoices and payments", () => {
  it("sells a plan with registration fee, GST and a part payment", async () => {
    const m = await f.member();
    const r = await sell(m.id, f.plan("Monthly").id, { includeRegistration: true, payment: { amount: 100000, mode: "upi", reference: "UPI12345678" } });
    expect(r.invoice.total).toBe(180000);
    expect(r.invoice.cgst + r.invoice.sgst + r.invoice.taxable).toBe(180000);
    expect(r.invoice.number).toMatch(/^FBC\/\d{4}-\d{2}\/\d{4}$/);
    expect(r.memberships[0]).toMatchObject({ startDate: today, category: "membership" });
    const [inv] = await f.db.select().from(s.invoices).where(eq(s.invoices.id, r.invoice.id));
    expect(inv).toMatchObject({ paid: 100000, status: "partial" });
    await expect(recordPayment(f.db, { invoiceId: inv.id, amount: 90000, mode: "cash", reference: "", note: "", userId: f.owner.id }, billing)).rejects.toThrow(/more than the balance/);
    await recordPayment(f.db, { invoiceId: inv.id, amount: 80000, mode: "cash", reference: "", note: "", userId: f.owner.id }, billing);
    const [paid] = await f.db.select().from(s.invoices).where(eq(s.invoices.id, inv.id));
    expect(paid.status).toBe("paid");
    await expect(recordPayment(f.db, { invoiceId: inv.id, amount: 1, mode: "cash", reference: "", note: "", userId: f.owner.id }, billing)).rejects.toThrow(/fully paid/);
  });

  it("enforces the front-desk discount limit and requires a reason", async () => {
    const m = await f.member();
    await expect(createSale(f.db, { memberId: m.id, branchId: f.branch.id, userId: f.owner.id, items: [{ planId: f.plan("Monthly").id, discount: 30000 }], includeRegistration: false, discountReason: "x", notes: "", payment: null, maxDiscountPct: 10 }, billing)).rejects.toThrow(/above 10%/);
    await expect(createSale(f.db, { memberId: m.id, branchId: f.branch.id, userId: f.owner.id, items: [{ planId: f.plan("Monthly").id, discount: 10000 }], includeRegistration: false, discountReason: "", notes: "", payment: null, maxDiscountPct: 10 }, billing)).rejects.toThrow(/reason/);
    const ok = await createSale(f.db, { memberId: m.id, branchId: f.branch.id, userId: f.owner.id, items: [{ planId: f.plan("Monthly").id, discount: 15000 }], includeRegistration: false, discountReason: "Referral", notes: "", payment: null, maxDiscountPct: 10 }, billing);
    expect(ok.invoice.total).toBe(135000);
  });

  it("renewal starts the day after the current period, stacked lines too", async () => {
    const m = await f.member();
    const first = await sell(m.id, f.plan("Monthly").id);
    const end1 = first.memberships[0].endDate;
    expect(await renewalStart(f.db, m.id)).toBe(addDays(end1, 1));
    const second = await sell(m.id, f.plan("Monthly").id);
    expect(second.memberships[0].startDate).toBe(addDays(end1, 1));
    const st = memberStatus(await f.db.select().from(s.memberships).where(eq(s.memberships.memberId, m.id)), today);
    expect(st.endDate).toBe(second.memberships[0].endDate); // chained coverage
    expect(st.state).toBe("active");
  });

  it("invoice numbers are unique under 25 parallel requests", async () => {
    const nums = await Promise.all(Array.from({ length: 25 }, () => f.db.transaction((tx) => nextInvoiceNumber(tx, "PAR", today))));
    expect(new Set(nums).size).toBe(25);
  });

  it("refunds never exceed what was paid; full refund cancels the membership", async () => {
    const m = await f.member();
    const r = await sell(m.id, f.plan("Monthly").id, { payment: { amount: 150000, mode: "cash", reference: "" } });
    await expect(refundInvoice(f.db, { invoiceId: r.invoice.id, amount: 150001, mode: "cash", reason: "x", cancelMemberships: true, userId: f.owner.id }, billing)).rejects.toThrow(/at most/);
    await expect(refundInvoice(f.db, { invoiceId: r.invoice.id, amount: 1000, mode: "cash", reason: "", cancelMemberships: true, userId: f.owner.id }, billing)).rejects.toThrow(/reason/);
    await refundInvoice(f.db, { invoiceId: r.invoice.id, amount: 50000, mode: "cash", reason: "partial goodwill", cancelMemberships: true, userId: f.owner.id }, billing);
    let [ms] = await f.db.select().from(s.memberships).where(eq(s.memberships.id, r.memberships[0].id));
    expect(ms.status).toBe("active");
    await refundInvoice(f.db, { invoiceId: r.invoice.id, amount: 100000, mode: "cash", reason: "moved city", cancelMemberships: true, userId: f.owner.id }, billing);
    [ms] = await f.db.select().from(s.memberships).where(eq(s.memberships.id, r.memberships[0].id));
    expect(ms.status).toBe("cancelled");
    const [inv] = await f.db.select().from(s.invoices).where(eq(s.invoices.id, r.invoice.id));
    expect(inv).toMatchObject({ status: "refunded", refunded: 150000 });
    await expect(refundInvoice(f.db, { invoiceId: r.invoice.id, amount: 1, mode: "cash", reason: "again", cancelMemberships: false, userId: f.owner.id }, billing)).rejects.toThrow(/Nothing has been paid/);
  });

  it("void only works without money on the invoice", async () => {
    const m = await f.member();
    const paid = await sell(m.id, f.plan("Monthly").id, { payment: { amount: 1000, mode: "cash", reference: "" } });
    await expect(voidInvoice(f.db, { invoiceId: paid.invoice.id, reason: "mistake" })).rejects.toThrow(/Refund the payments first/);
    const unpaid = await sell(m.id, f.plan("Monthly").id);
    await voidInvoice(f.db, { invoiceId: unpaid.invoice.id, reason: "mistake" });
    const [ms] = await f.db.select().from(s.memberships).where(eq(s.memberships.id, unpaid.memberships[0].id));
    expect(ms.status).toBe("cancelled");
  });

  it("day close locks payments until the owner reopens", async () => {
    const [b2] = await f.db.insert(s.branches).values({ name: "Close test" }).returning();
    const m = await f.member();
    const r = await createSale(f.db, { memberId: m.id, branchId: b2.id, userId: f.owner.id, items: [{ planId: f.plan("Monthly").id, discount: 0 }], includeRegistration: false, discountReason: "", notes: "", payment: { amount: 50000, mode: "cash", reference: "" }, maxDiscountPct: null }, billing);
    const sum = await daySummary(f.db, b2.id, today);
    expect(sum.expectedCash).toBe(50000);
    await expect(closeDay(f.db, { branchId: b2.id, date: today, countedCash: 40000, note: "", userId: f.owner.id })).rejects.toThrow(/note/);
    const c = await closeDay(f.db, { branchId: b2.id, date: today, countedCash: 40000, note: "short by 100", userId: f.owner.id });
    expect(c.variance).toBe(-10000);
    await expect(recordPayment(f.db, { invoiceId: r.invoice.id, amount: 1000, mode: "cash", reference: "", note: "", userId: f.owner.id }, billing)).rejects.toThrow(/closed/);
    await reopenDay(f.db, { branchId: b2.id, date: today });
    await recordPayment(f.db, { invoiceId: r.invoice.id, amount: 1000, mode: "cash", reference: "", note: "", userId: f.owner.id }, billing);
  });
});

describe("freeze, transfer, upgrade", () => {
  it("freeze extends the end date within caps; early unfreeze returns unused days", async () => {
    const m = await f.member();
    const r = await sell(m.id, f.plan("Half-Yearly").id);
    const ms = r.memberships[0];
    await expect(freezeMembership(f.db, { membershipId: ms.id, start: today, days: 5, reason: "x", userId: f.owner.id, minDays: 7 })).rejects.toThrow(/at least 7/);
    await expect(freezeMembership(f.db, { membershipId: ms.id, start: today, days: 16, reason: "x", userId: f.owner.id, minDays: 7 })).rejects.toThrow(/Only 15/);
    await expect(freezeMembership(f.db, { membershipId: ms.id, start: addDays(today, -1), days: 7, reason: "x", userId: f.owner.id, minDays: 7 })).rejects.toThrow(/past/);
    const fr = await freezeMembership(f.db, { membershipId: ms.id, start: addDays(today, -0), days: 10, reason: "travel", userId: f.owner.id, minDays: 7, today });
    expect(fr.endDate).toBe(addDays(ms.endDate, 10));
    const list = await f.db.select().from(s.memberships).where(eq(s.memberships.memberId, m.id));
    expect(memberStatus(list, today).state).toBe("frozen");
    // Frozen member cannot check in.
    const ci = await checkIn(f.db, { memberId: m.id, branchId: f.branch.id, method: "desk", byUser: f.owner.id, block: true, grace: 0 });
    expect(ci.status).toBe("blocked");
    // Unfreeze 4 days later: 4 used, 6 returned.
    const later = addDays(today, 4);
    const u = await unfreezeMembership(f.db, { membershipId: ms.id, today: later });
    expect(u.returnedDays).toBe(6);
    expect(u.membership.endDate).toBe(addDays(ms.endDate, 4));
    expect(u.membership.freezeDaysUsed).toBe(4);
    // Freeze count is used up (1 allowed).
    await expect(freezeMembership(f.db, { membershipId: ms.id, start: addDays(later, 1), days: 7, reason: "x", userId: f.owner.id, minDays: 7, today: later })).rejects.toThrow(/limit/);
  });

  it("cancelling a future freeze before it starts restores the allowance", async () => {
    const m = await f.member();
    const ms = (await sell(m.id, f.plan("Yearly").id)).memberships[0];
    await freezeMembership(f.db, { membershipId: ms.id, start: addDays(today, 5), days: 10, reason: "trip", userId: f.owner.id, minDays: 7 });
    const u = await unfreezeMembership(f.db, { membershipId: ms.id, today });
    expect(u.returnedDays).toBe(10);
    expect(u.membership).toMatchObject({ endDate: ms.endDate, freezeDaysUsed: 0, freezeCountUsed: 0, frozenFrom: null });
  });

  it("monthly plan cannot be frozen", async () => {
    const m = await f.member();
    const ms = (await sell(m.id, f.plan("Monthly").id)).memberships[0];
    await expect(freezeMembership(f.db, { membershipId: ms.id, start: today, days: 7, reason: "x", userId: f.owner.id, minDays: 7 })).rejects.toThrow(/does not allow/);
  });

  it("transfer moves the remaining days and ends the source", async () => {
    const a = await f.member("A");
    const b = await f.member("B");
    const ms = (await sell(a.id, f.plan("Half-Yearly").id)).memberships[0];
    await expect(transferMembership(f.db, { membershipId: ms.id, toMemberId: a.id, userId: f.owner.id })).rejects.toThrow(/different member/);
    const t = await transferMembership(f.db, { membershipId: ms.id, toMemberId: b.id, userId: f.owner.id });
    expect(t).toMatchObject({ memberId: b.id, startDate: today, endDate: ms.endDate, price: 0, transferable: false });
    const [src] = await f.db.select().from(s.memberships).where(eq(s.memberships.id, ms.id));
    expect(src.status).toBe("transferred");
    expect(memberStatus([src], today).state).toBe("none");
    await expect(transferMembership(f.db, { membershipId: ms.id, toMemberId: b.id, userId: f.owner.id })).rejects.toThrow(/active/);
    const monthly = (await sell(a.id, f.plan("Monthly").id)).memberships[0];
    await expect(transferMembership(f.db, { membershipId: monthly.id, toMemberId: b.id, userId: f.owner.id })).rejects.toThrow(/not transferable/);
  });

  it("upgrade credits the unused value and starts the new plan today", async () => {
    const m = await f.member();
    const ms = (await sell(m.id, f.plan("Monthly").id)).memberships[0];
    const credit = remainingCredit(ms, today);
    expect(credit).toBe(150000); // unused on day 1
    const up = await createSale(f.db, { memberId: m.id, branchId: f.branch.id, userId: f.owner.id, items: [{ planId: f.plan("Yearly").id, discount: 0, upgradeFromId: ms.id }], includeRegistration: false, discountReason: "", notes: "", payment: null, maxDiscountPct: 10 }, billing);
    expect(up.invoice.total).toBe(1299900 - 150000);
    expect(up.memberships[0].startDate).toBe(today);
    const [old] = await f.db.select().from(s.memberships).where(eq(s.memberships.id, ms.id));
    expect(old.status).toBe("upgraded");
    // Cancelling the upgrade invoice restores the original plan.
    await voidInvoice(f.db, { invoiceId: up.invoice.id, reason: "member changed mind" });
    const [restored] = await f.db.select().from(s.memberships).where(eq(s.memberships.id, ms.id));
    expect(restored).toMatchObject({ status: "active", endDate: ms.endDate });
  });

  it("remaining credit is pro-rata", () => {
    expect(remainingCredit({ price: 300000, startDate: "2026-11-01", endDate: "2026-11-30" }, "2026-11-16")).toBe(150000);
    expect(remainingCredit({ price: 300000, startDate: "2026-11-01", endDate: "2026-11-30" }, "2026-12-01")).toBe(0);
  });
});

describe("check-ins", () => {
  it("one check-in per member per IST day, even with 10 parallel taps", async () => {
    const m = await f.member();
    await sell(m.id, f.plan("Monthly").id);
    const res = await Promise.all(Array.from({ length: 10 }, () => checkIn(f.db, { memberId: m.id, branchId: f.branch.id, method: "qr", byUser: null, block: true, grace: 0 })));
    expect(res.filter((r) => r.status === "ok")).toHaveLength(1);
    expect(res.filter((r) => r.status === "duplicate")).toHaveLength(9);
  });
  it("blocks expired members unless overridden or within grace", async () => {
    const m = await f.member();
    await f.db.insert(s.memberships).values({ memberId: m.id, planName: "Old", startDate: addDays(today, -40), endDate: addDays(today, -2), baseEndDate: addDays(today, -2) });
    const blocked = await checkIn(f.db, { memberId: m.id, branchId: f.branch.id, method: "desk", byUser: f.owner.id, block: true, grace: 0 });
    expect(blocked).toMatchObject({ status: "blocked" });
    const grace = await checkIn(f.db, { memberId: m.id, branchId: f.branch.id, method: "desk", byUser: f.owner.id, block: true, grace: 3 });
    expect(grace.status).toBe("ok");
    const n = await f.member();
    const over = await checkIn(f.db, { memberId: n.id, branchId: f.branch.id, method: "desk", byUser: f.owner.id, block: true, grace: 0, overrideReason: "paying today" });
    expect(over.status).toBe("ok");
  });
  it("uses the IST calendar day for late-night check-ins", async () => {
    const m = await f.member();
    await sell(m.id, f.plan("Monthly").id);
    const at = new Date(`${today}T23:50:00+05:30`);
    const r = await checkIn(f.db, { memberId: m.id, branchId: f.branch.id, method: "desk", byUser: null, block: false, grace: 0, at });
    expect(r.status).toBe("ok");
    const [row] = await f.db.select().from(s.checkIns).where(eq(s.checkIns.memberId, m.id));
    expect(row.date).toBe(today);
  });
});

describe("classes", () => {
  it("capacity + waitlist under parallel bookings, cancellation promotes, cutoff enforced", async () => {
    const [ct] = await f.db.insert(s.classTypes).values({ name: "HIIT", capacity: 3 }).returning();
    const date = addDays(today, 1);
    const [sess] = await f.db.insert(s.classSessions).values({ classTypeId: ct.id, branchId: f.branch.id, date, startTime: "07:00", startsAt: new Date(`${date}T07:00:00+05:30`), capacity: 3 }).returning();
    const ms = await Promise.all(Array.from({ length: 6 }, (_, i) => f.member(`C${i}`)));
    for (const m of ms) await sell(m.id, f.plan("Monthly").id);
    const res = await Promise.all(ms.map((m) => bookClass(f.db, { sessionId: sess.id, memberId: m.id, requireMembership: true, windowDays: 7 })));
    expect(res.filter((r) => r.status === "booked")).toHaveLength(3);
    expect(res.filter((r) => r.status === "waitlist")).toHaveLength(3);
    await expect(bookClass(f.db, { sessionId: sess.id, memberId: ms[0].id, requireMembership: true, windowDays: 7 })).rejects.toThrow(/Already booked/);
    const bookedIdx = res.findIndex((r) => r.status === "booked");
    const { promoted } = await cancelBooking(f.db, { sessionId: sess.id, memberId: ms[bookedIdx].id, cutoffHours: 2, now: new Date(`${date}T00:00:00+05:30`) });
    expect(promoted).not.toBeNull();
    const booked = await f.db.select().from(s.classBookings).where(eq(s.classBookings.sessionId, sess.id));
    expect(booked.filter((b) => b.status === "booked")).toHaveLength(3);
    const someone = booked.find((b) => b.status === "booked")!;
    await expect(cancelBooking(f.db, { sessionId: sess.id, memberId: someone.memberId, cutoffHours: 2, now: new Date(`${date}T06:00:00+05:30`) })).rejects.toThrow(/up to 2 hour/);
  });
  it("requires an active membership and blocks past classes", async () => {
    const [ct] = await f.db.insert(s.classTypes).values({ name: "Yoga", capacity: 10 }).returning();
    const date = addDays(today, 1);
    const [sess] = await f.db.insert(s.classSessions).values({ classTypeId: ct.id, date, startTime: "06:30", startsAt: new Date(`${date}T06:30:00+05:30`), capacity: 10 }).returning();
    const m = await f.member();
    await expect(bookClass(f.db, { sessionId: sess.id, memberId: m.id, requireMembership: true, windowDays: 7 })).rejects.toThrow(/active membership/);
    await expect(bookClass(f.db, { sessionId: sess.id, memberId: m.id, requireMembership: false, windowDays: 7, now: new Date(`${date}T07:00:00+05:30`) })).rejects.toThrow(/started/);
  });
});

describe("personal training", () => {
  it("completes sessions up to the package size, accrues commission, respects trainer scope", async () => {
    const m = await f.member();
    const r = await createSale(f.db, { memberId: m.id, branchId: f.branch.id, userId: f.owner.id, items: [{ planId: f.plan("PT 12").id, discount: 0, trainerId: f.trainer.id }], includeRegistration: false, discountReason: "", notes: "", payment: null, maxDiscountPct: null, trainerCommission: async () => 50 }, billing);
    const pkg = r.memberships[0];
    expect(pkg).toMatchObject({ sessionsTotal: 12, commissionPct: 50, trainerId: f.trainer.id });
    await expect(completePtSession(f.db, { membershipId: pkg.id, notes: "", actor: { id: f.trainer2.id, role: "trainer" } })).rejects.toThrow(/own clients/);
    const all = await Promise.allSettled(Array.from({ length: 15 }, () => completePtSession(f.db, { membershipId: pkg.id, notes: "", actor: { id: f.trainer.id, role: "trainer" } })));
    expect(all.filter((x) => x.status === "fulfilled")).toHaveLength(12);
    const [after] = await f.db.select().from(s.memberships).where(eq(s.memberships.id, pkg.id));
    expect(after.sessionsUsed).toBe(12);
    const sessions = await f.db.select().from(s.ptSessions).where(eq(s.ptSessions.membershipId, pkg.id));
    expect(sessions.reduce((t, x) => t + x.commission, 0)).toBe(12 * 50000);
  });
});
