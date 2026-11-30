import { and, eq, isNull, sql } from "drizzle-orm";
import { nextCounter, type DB, type Executor } from "@/db";
import { dayCloses, invoiceItems, invoices, memberships, payments, plans, type PaymentMode } from "@/db/schema";
import { UserError } from "@/lib/action";
import { gstLine } from "@/lib/money";
import { addDays, financialYear, todayIST } from "@/lib/time";
import type { SettingValue } from "@/lib/settings";
import { cancelMemberships, closeForUpgrade, planEndDate, renewalStart } from "./memberships";

export type LineInput = {
  kind: "membership" | "pt" | "addon" | "class_pack" | "registration" | "product" | "fee" | "other";
  refId?: string | null;
  description: string;
  sac?: string;
  qty: number;
  unitPrice: number; // paise
  discount: number; // paise, for the whole line
  taxRateBp: number;
};

export type ComputedLine = LineInput & { taxable: number; tax: number; cgst: number; sgst: number; total: number };

/** Computes every line and the invoice totals. Unregistered gyms charge no GST (bill of supply). */
export function computeInvoice(lines: LineInput[], opts: { inclusive: boolean; gstRegistered: boolean }) {
  const out: ComputedLine[] = [];
  let subtotal = 0, discount = 0, taxable = 0, cgst = 0, sgst = 0, total = 0;
  for (const l of lines) {
    if (!Number.isInteger(l.qty) || l.qty < 1) throw new UserError("Quantity must be at least 1.");
    if (!Number.isInteger(l.unitPrice) || l.unitPrice < 0) throw new UserError("Price cannot be negative.");
    const gross = l.unitPrice * l.qty;
    if (!Number.isInteger(l.discount) || l.discount < 0 || l.discount > gross) throw new UserError("A discount cannot be more than the line amount.");
    const rate = opts.gstRegistered ? l.taxRateBp : 0;
    const t = gstLine(gross - l.discount, rate, opts.inclusive);
    out.push({ ...l, taxRateBp: rate, ...t });
    subtotal += gross;
    discount += l.discount;
    taxable += t.taxable;
    cgst += t.cgst;
    sgst += t.sgst;
    total += t.total;
  }
  return { lines: out, subtotal, discount, taxable, cgst, sgst, total };
}

export async function nextInvoiceNumber(tx: Executor, prefix: string, date: string) {
  const fy = financialYear(date);
  const n = await nextCounter(tx, `inv:${prefix}:${fy}`);
  return `${prefix}/${fy}/${String(n).padStart(4, "0")}`;
}

export async function nextReceiptNumber(tx: Executor, prefix: string, date: string) {
  const fy = financialYear(date);
  const n = await nextCounter(tx, `rct:${prefix}:${fy}`);
  return `${prefix}/${fy}/${String(n).padStart(5, "0")}`;
}

async function assertDayOpen(tx: Executor, branchId: string | null, date: string) {
  if (!branchId) return;
  const [c] = await tx
    .select({ id: dayCloses.id })
    .from(dayCloses)
    .where(and(eq(dayCloses.branchId, branchId), eq(dayCloses.date, date), isNull(dayCloses.reopenedAt)))
    .limit(1);
  if (c) throw new UserError("Today's cash is already closed for this branch. Ask the owner to reopen the day.");
}

export type SaleInput = {
  memberId: string;
  branchId: string | null;
  userId: string;
  items: {
    planId?: string;
    startDate?: string | null; // memberships/PT: default = renewal start
    trainerId?: string | null;
    upgradeFromId?: string | null;
    discount: number;
    custom?: { description: string; unitPrice: number; qty: number; taxRateBp: number; kind: LineInput["kind"]; sac?: string };
  }[];
  includeRegistration: boolean;
  discountReason: string;
  notes: string;
  payment?: { amount: number; mode: PaymentMode; reference: string } | null;
  maxDiscountPct: number | null; // null = unlimited (manager/owner)
  trainerCommission?: (trainerId: string) => Promise<number>;
};

/**
 * POS checkout in one transaction: creates memberships / PT packages for plan lines, the
 * GST invoice with an atomic financial-year number, and (optionally) the first payment.
 */
export async function createSale(db: DB, input: SaleInput, billing: SettingValue<"billing">, today = todayIST()) {
  if (!input.items.length) throw new UserError("Add at least one item.");
  return db.transaction(async (tx) => {
    const lines: LineInput[] = [];
    const toCreate: { lineIndex: number; values: typeof memberships.$inferInsert }[] = [];
    const nextStart: Record<string, string> = {};
    for (const it of input.items) {
      if (it.custom) {
        lines.push({ kind: it.custom.kind, description: it.custom.description, sac: it.custom.sac ?? "", qty: it.custom.qty, unitPrice: it.custom.unitPrice, discount: it.discount, taxRateBp: it.custom.taxRateBp });
        continue;
      }
      const [plan] = await tx.select().from(plans).where(eq(plans.id, it.planId ?? "00000000-0000-0000-0000-000000000000")).limit(1);
      if (!plan || !plan.active) throw new UserError("That plan is not available.");
      let discount = it.discount;
      let note = "";
      if (it.upgradeFromId) {
        const { credit, membership } = await closeForUpgrade(tx, it.upgradeFromId, today);
        if (membership.memberId !== input.memberId) throw new UserError("That membership belongs to another member.");
        discount += Math.min(credit, plan.price - discount);
        note = `Upgrade from ${membership.planName}`;
      }
      const cat = plan.category;
      const start = it.upgradeFromId ? today : it.startDate || nextStart[cat] || (await renewalStart(tx, input.memberId, cat, today));
      if (start < addDays(today, -31)) throw new UserError("Start date can be back-dated by at most 31 days.");
      if (start > addDays(today, 365)) throw new UserError("Start date is too far in the future.");
      const end = planEndDate(plan, start);
      nextStart[cat] = addDays(end, 1);
      if (cat === "pt" && !it.trainerId) throw new UserError("Choose a trainer for the PT package.");
      const commissionPct = cat === "pt" && it.trainerId && input.trainerCommission ? await input.trainerCommission(it.trainerId) : 0;
      lines.push({ kind: cat, refId: null, description: `${plan.name}${cat === "membership" || cat === "pt" ? ` (${start} to ${end})` : ""}${note ? ` — ${note}` : ""}`, sac: plan.sac, qty: 1, unitPrice: plan.price, discount, taxRateBp: plan.taxRateBp });
      toCreate.push({
        lineIndex: lines.length - 1,
        values: {
          memberId: input.memberId,
          planId: plan.id,
          planName: plan.name,
          category: cat,
          startDate: start,
          endDate: end,
          baseEndDate: end,
          price: plan.price - discount,
          freezeDaysAllowed: plan.freezeDays,
          freezeCountAllowed: plan.freezeCount,
          transferable: plan.transferable,
          upgradedFromId: it.upgradeFromId ?? null,
          trainerId: it.trainerId ?? null,
          sessionsTotal: plan.sessions,
          commissionPct,
          branchId: input.branchId,
          note,
          createdBy: input.userId,
        },
      });
      if (input.includeRegistration && plan.registrationFee > 0 && cat === "membership") {
        lines.push({ kind: "registration", description: "Registration / admission fee", sac: plan.sac, qty: 1, unitPrice: plan.registrationFee, discount: 0, taxRateBp: plan.taxRateBp });
        input.includeRegistration = false; // once per invoice
      }
    }
    // Discount policy (upgrade credits are not discretionary, so they are excluded).
    const discretionary = input.items.reduce((s, i) => s + i.discount, 0);
    const gross = lines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
    if (discretionary > 0 && !input.discountReason.trim()) throw new UserError("Enter a reason for the discount.");
    if (input.maxDiscountPct != null && gross > 0 && discretionary * 100 > gross * input.maxDiscountPct)
      throw new UserError(`Discounts above ${input.maxDiscountPct}% need a manager.`);

    const c = computeInvoice(lines, { inclusive: billing.pricesIncludeTax, gstRegistered: billing.gstRegistered });
    if (input.payment && input.payment.amount > c.total) throw new UserError("Payment is more than the invoice total.");
    if (input.payment && input.payment.amount > 0) await assertDayOpen(tx, input.branchId, today);
    const number = await nextInvoiceNumber(tx, billing.invoicePrefix, today);
    const [inv] = await tx
      .insert(invoices)
      .values({
        number,
        memberId: input.memberId,
        branchId: input.branchId,
        date: today,
        subtotal: c.subtotal,
        discount: c.discount,
        taxable: c.taxable,
        cgst: c.cgst,
        sgst: c.sgst,
        igst: 0,
        total: c.total,
        status: c.total === 0 ? "paid" : "unpaid",
        taxInclusive: billing.pricesIncludeTax,
        gstin: billing.gstRegistered ? billing.gstin : "",
        discountReason: input.discountReason.slice(0, 200),
        notes: input.notes.slice(0, 500),
        createdBy: input.userId,
      })
      .returning();
    const created: (typeof memberships.$inferSelect)[] = [];
    for (const t of toCreate) {
      const [m] = await tx.insert(memberships).values({ ...t.values, invoiceId: inv.id }).returning();
      created.push(m);
      c.lines[t.lineIndex].refId = m.id;
    }
    await tx.insert(invoiceItems).values(
      c.lines.map((l) => ({ invoiceId: inv.id, kind: l.kind, refId: l.refId ?? null, description: l.description.slice(0, 200), sac: l.sac ?? "", qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, taxRateBp: l.taxRateBp, taxable: l.taxable, tax: l.tax, total: l.total })),
    );
    let payment: typeof payments.$inferSelect | null = null;
    if (input.payment && input.payment.amount > 0) {
      payment = await insertPayment(tx, { invoice: inv, amount: input.payment.amount, mode: input.payment.mode, reference: input.payment.reference, note: "", userId: input.userId, kind: "payment", receiptPrefix: billing.receiptPrefix, today });
    }
    return { invoice: inv, memberships: created, payment };
  });
}

async function insertPayment(
  tx: Executor,
  p: { invoice: typeof invoices.$inferSelect; amount: number; mode: PaymentMode; reference: string; note: string; userId: string; kind: "payment" | "refund"; receiptPrefix: string; today: string },
) {
  const receiptNo = await nextReceiptNumber(tx, p.kind === "refund" ? "RFD" : p.receiptPrefix, p.today);
  const [row] = await tx
    .insert(payments)
    .values({ receiptNo, invoiceId: p.invoice.id, memberId: p.invoice.memberId, branchId: p.invoice.branchId, amount: p.amount, mode: p.mode, reference: p.reference.slice(0, 80), kind: p.kind, date: p.today, note: p.note.slice(0, 200), createdBy: p.userId })
    .returning();
  const paid = p.invoice.paid + (p.kind === "payment" ? p.amount : 0);
  const refunded = p.invoice.refunded + (p.kind === "refund" ? p.amount : 0);
  const status = p.kind === "refund" && refunded >= paid ? "refunded" : paid >= p.invoice.total ? "paid" : paid > 0 ? "partial" : "unpaid";
  await tx.update(invoices).set({ paid, refunded, status }).where(eq(invoices.id, p.invoice.id));
  return row;
}

async function lockInvoice(tx: Executor, id: string) {
  const [inv] = await tx.select().from(invoices).where(eq(invoices.id, id)).for("update").limit(1);
  if (!inv) throw new UserError("Invoice not found.");
  return inv;
}

/** Records a payment against an invoice; never more than the amount due. */
export async function recordPayment(
  db: DB,
  input: { invoiceId: string; amount: number; mode: PaymentMode; reference: string; note: string; userId: string },
  billing: SettingValue<"billing">,
  today = todayIST(),
) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new UserError("Enter an amount greater than zero.");
  if (input.mode === "upi" && input.reference && !/^[A-Za-z0-9-]{6,40}$/.test(input.reference)) throw new UserError("UPI reference should be 6-40 letters/digits.");
  return db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, input.invoiceId);
    if (inv.status === "cancelled" || inv.status === "refunded") throw new UserError("This invoice is closed.");
    const due = inv.total - inv.paid;
    if (due <= 0) throw new UserError("This invoice is already fully paid.");
    if (input.amount > due) throw new UserError(`Amount is more than the balance due (₹${(due / 100).toFixed(2)}).`);
    await assertDayOpen(tx, inv.branchId, today);
    return insertPayment(tx, { invoice: inv, amount: input.amount, mode: input.mode, reference: input.reference, note: input.note, userId: input.userId, kind: "payment", receiptPrefix: billing.receiptPrefix, today });
  });
}

/** Refund up to the net amount paid. A full refund can also cancel the memberships on the invoice. */
export async function refundInvoice(
  db: DB,
  input: { invoiceId: string; amount: number; mode: PaymentMode; reason: string; cancelMemberships: boolean; userId: string },
  billing: SettingValue<"billing">,
  today = todayIST(),
) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new UserError("Enter a refund amount greater than zero.");
  if (!input.reason.trim()) throw new UserError("Enter a reason for the refund.");
  return db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, input.invoiceId);
    if (inv.status === "cancelled") throw new UserError("This invoice is cancelled.");
    const refundable = inv.paid - inv.refunded;
    if (refundable <= 0) throw new UserError("Nothing has been paid on this invoice yet.");
    if (input.amount > refundable) throw new UserError(`You can refund at most ₹${(refundable / 100).toFixed(2)}.`);
    await assertDayOpen(tx, inv.branchId, today);
    const row = await insertPayment(tx, { invoice: inv, amount: input.amount, mode: input.mode, reference: "", note: input.reason, userId: input.userId, kind: "refund", receiptPrefix: billing.receiptPrefix, today });
    if (input.cancelMemberships && input.amount === refundable) {
      const ms = await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.invoiceId, inv.id));
      await cancelMemberships(tx, ms.map((m) => m.id), `Refunded on ${today}`);
    }
    return row;
  });
}

/** Void an invoice that has no money on it; its memberships are cancelled. */
export async function voidInvoice(db: DB, input: { invoiceId: string; reason: string }) {
  if (!input.reason.trim()) throw new UserError("Enter a reason for cancelling the invoice.");
  return db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, input.invoiceId);
    if (inv.status === "cancelled") throw new UserError("Already cancelled.");
    if (inv.paid - inv.refunded > 0) throw new UserError("Refund the payments first, then cancel the invoice.");
    await tx.update(invoices).set({ status: "cancelled", notes: `${inv.notes}\nCancelled: ${input.reason}`.trim().slice(0, 600) }).where(eq(invoices.id, inv.id));
    const ms = await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.invoiceId, inv.id));
    await cancelMemberships(tx, ms.map((m) => m.id), "Invoice cancelled");
    return inv;
  });
}

export async function daySummary(db: Executor, branchId: string, date: string) {
  const rows = await db
    .select({ mode: payments.mode, kind: payments.kind, total: sql<number>`coalesce(sum(${payments.amount}),0)::int`, count: sql<number>`count(*)::int` })
    .from(payments)
    .where(and(eq(payments.branchId, branchId), eq(payments.date, date)))
    .groupBy(payments.mode, payments.kind);
  const totals: Record<string, number> = { cash: 0, upi: 0, card: 0, bank: 0, cheque: 0 };
  let refunds = 0, count = 0;
  for (const r of rows) {
    const v = Number(r.total);
    totals[r.mode] = (totals[r.mode] ?? 0) + (r.kind === "refund" ? -v : v);
    if (r.kind === "refund") refunds += v;
    count += Number(r.count);
  }
  const net = Object.values(totals).reduce((a, b) => a + b, 0);
  return { totals, refunds, net, expectedCash: totals.cash, count };
}

export async function closeDay(db: DB, input: { branchId: string; date: string; countedCash: number; note: string; userId: string }) {
  if (!Number.isInteger(input.countedCash) || input.countedCash < 0) throw new UserError("Enter the cash counted in the drawer.");
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(dayCloses).where(and(eq(dayCloses.branchId, input.branchId), eq(dayCloses.date, input.date))).for("update").limit(1);
    if (existing && !existing.reopenedAt) throw new UserError("This day is already closed.");
    const s = await daySummary(tx, input.branchId, input.date);
    const variance = input.countedCash - s.expectedCash;
    if (variance !== 0 && !input.note.trim()) throw new UserError("Cash does not match. Add a note explaining the difference.");
    const values = { branchId: input.branchId, date: input.date, totals: s.totals, expectedCash: s.expectedCash, countedCash: input.countedCash, variance, note: input.note.slice(0, 300), closedBy: input.userId, reopenedAt: null };
    if (existing) {
      const [r] = await tx.update(dayCloses).set(values).where(eq(dayCloses.id, existing.id)).returning();
      return r;
    }
    const [r] = await tx.insert(dayCloses).values(values).returning();
    return r;
  });
}

export async function reopenDay(db: DB, input: { branchId: string; date: string }) {
  const r = await db.update(dayCloses).set({ reopenedAt: new Date() }).where(and(eq(dayCloses.branchId, input.branchId), eq(dayCloses.date, input.date), isNull(dayCloses.reopenedAt))).returning();
  if (!r.length) throw new UserError("This day is not closed.");
  return r[0];
}
