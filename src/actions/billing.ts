"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { branches, members, PAYMENT_MODES, users } from "@/db/schema";
import { toActionError, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { clientIp, requirePerm } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { parseRupees } from "@/lib/money";
import { getSetting } from "@/lib/settings";
import { todayIST } from "@/lib/time";
import { closeDay, createSale, recordPayment, refundInvoice, reopenDay, voidInvoice } from "@/server/billing";

const uuid = z.string().uuid();
const rupees = (label: string, allowZero = true) =>
  z
    .string()
    .trim()
    .default("")
    .transform((v, ctx) => {
      if (v === "") return 0;
      const p = parseRupees(v);
      if (p == null || (!allowZero && p === 0)) ctx.addIssue({ code: "custom", message: `Enter a valid ${label}` });
      return p ?? 0;
    });

const ItemSchema = z.object({
  planId: z.string().uuid().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  trainerId: z.string().uuid().optional().or(z.literal("")),
  upgradeFromId: z.string().uuid().optional().or(z.literal("")),
  discount: z.number().int().min(0),
  custom: z
    .object({ description: z.string().trim().min(2).max(120), unitPrice: z.number().int().min(0), qty: z.number().int().min(1).max(100), taxRateBp: z.number().int().min(0).max(2800), kind: z.enum(["product", "fee", "other"]) })
    .optional(),
});

/** POS checkout. Items arrive as JSON from the client cart; all prices are re-read on the server. */
export async function checkoutAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let invoiceId = "";
  try {
    const user = await requirePerm("billing.create");
    const memberId = z.string({ message: "Choose a member" }).uuid("Choose a member").parse(fd.get("memberId"));
    const items = z.array(ItemSchema).min(1, "Add at least one item").max(20).parse(JSON.parse(String(fd.get("items") ?? "[]")));
    const discountReason = z.string().trim().max(200).parse(fd.get("discountReason") ?? "");
    const notes = z.string().trim().max(500).parse(fd.get("notes") ?? "");
    const amount = rupees("payment amount").parse(fd.get("payAmount") ?? "");
    const mode = z.enum(PAYMENT_MODES).parse(fd.get("payMode") ?? "cash");
    const reference = z.string().trim().max(60).parse(fd.get("payRef") ?? "");
    if (items.some((i) => i.upgradeFromId) && !can(user.role, "memberships.transfer")) throw new UserError("Only a manager can do upgrades.");
    if (items.some((i) => i.planId) && !can(user.role, "memberships.sell")) throw new UserError("You cannot sell plans.");
    const db = await getDb();
    const [billing, rules, [m]] = await Promise.all([getSetting(db, "billing"), getSetting(db, "rules"), db.select().from(members).where(eq(members.id, memberId)).limit(1)]);
    if (!m || m.deletedAt) throw new UserError("Member not found.");
    void rules;
    let branchId = m.branchId ?? user.branchId ?? (await activeBranch(user));
    if (!branchId) branchId = (await db.select({ id: branches.id }).from(branches).limit(1))[0]?.id ?? null;
    const commissions = new Map((await db.select({ id: users.id, pct: users.commissionPct }).from(users).where(eq(users.role, "trainer"))).map((t) => [t.id, t.pct]));
    const r = await createSale(
      db,
      {
        memberId,
        branchId,
        userId: user.id,
        items: items.map((i) => ({ planId: i.planId, startDate: i.startDate || null, trainerId: i.trainerId || null, upgradeFromId: i.upgradeFromId || null, discount: i.discount, custom: i.custom })),
        includeRegistration: fd.get("registration") === "1",
        discountReason,
        notes,
        payment: amount > 0 ? { amount, mode, reference } : null,
        maxDiscountPct: can(user.role, "billing.discount_unlimited") ? null : billing.deskMaxDiscountPct,
        trainerCommission: async (id) => {
          if (!commissions.has(id)) throw new UserError("Choose a valid trainer.");
          return commissions.get(id)!;
        },
      },
      billing,
    );
    invoiceId = r.invoice.id;
    await audit(db, { userId: user.id, userName: user.name, action: "invoice.create", entity: "invoice", entityId: invoiceId, details: { total: r.invoice.total, paid: amount, items: items.length, discount: r.invoice.discount }, ip: await clientIp() });
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/billing/${invoiceId}?new=1`);
}

export async function paymentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("billing.create");
    const invoiceId = uuid.parse(fd.get("invoiceId"));
    const amount = rupees("amount", false).parse(fd.get("amount") ?? "");
    const mode = z.enum(PAYMENT_MODES).parse(fd.get("mode"));
    const reference = z.string().trim().max(60).parse(fd.get("reference") ?? "");
    const db = await getDb();
    const billing = await getSetting(db, "billing");
    const p = await recordPayment(db, { invoiceId, amount, mode, reference, note: "", userId: user.id }, billing);
    await audit(db, { userId: user.id, userName: user.name, action: "payment.create", entity: "invoice", entityId: invoiceId, details: { amount, mode } });
    revalidatePath(`/billing/${invoiceId}`);
    return { ok: true, message: `Payment recorded. Receipt ${p.receiptNo}.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function refundAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("billing.refund");
    const invoiceId = uuid.parse(fd.get("invoiceId"));
    const amount = rupees("refund amount", false).parse(fd.get("amount") ?? "");
    const mode = z.enum(PAYMENT_MODES).parse(fd.get("mode"));
    const reason = z.string().trim().max(200).parse(fd.get("reason") ?? "");
    const db = await getDb();
    const billing = await getSetting(db, "billing");
    const p = await refundInvoice(db, { invoiceId, amount, mode, reason, cancelMemberships: fd.get("cancelMemberships") === "1", userId: user.id }, billing);
    await audit(db, { userId: user.id, userName: user.name, action: "payment.refund", entity: "invoice", entityId: invoiceId, details: { amount, mode } });
    revalidatePath(`/billing/${invoiceId}`);
    return { ok: true, message: `Refund recorded (${p.receiptNo}).` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function voidAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("billing.void");
    const invoiceId = uuid.parse(fd.get("invoiceId"));
    const reason = z.string().trim().max(200).parse(fd.get("reason") ?? "");
    const db = await getDb();
    await voidInvoice(db, { invoiceId, reason });
    await audit(db, { userId: user.id, userName: user.name, action: "invoice.cancel", entity: "invoice", entityId: invoiceId });
    revalidatePath(`/billing/${invoiceId}`);
    return { ok: true, message: "Invoice cancelled; linked memberships cancelled." };
  } catch (e) {
    return toActionError(e);
  }
}

async function closingBranch(user: { branchId: string | null }, fd: FormData) {
  const b = fd.get("branchId");
  if (user.branchId) return user.branchId;
  return uuid.parse(b);
}

export async function closeDayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("billing.dayclose");
    const branchId = await closingBranch(user, fd);
    const countedCash = rupees("cash amount").parse(fd.get("counted") ?? "");
    const note = z.string().trim().max(300).parse(fd.get("note") ?? "");
    const db = await getDb();
    const c = await closeDay(db, { branchId, date: todayIST(), countedCash, note, userId: user.id });
    await audit(db, { userId: user.id, userName: user.name, action: "dayclose.close", entity: "branch", entityId: branchId, details: { expected: c.expectedCash, counted: c.countedCash, variance: c.variance } });
    revalidatePath("/billing/day-close");
    return { ok: true, message: c.variance === 0 ? "Day closed. Cash matches." : `Day closed with a variance of ₹${(c.variance / 100).toFixed(2)}.` };
  } catch (e) {
    return toActionError(e);
  }
}

export async function reopenDayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await requirePerm("billing.reopen");
    const branchId = uuid.parse(fd.get("branchId"));
    const db = await getDb();
    await reopenDay(db, { branchId, date: todayIST() });
    await audit(db, { userId: user.id, userName: user.name, action: "dayclose.reopen", entity: "branch", entityId: branchId });
    revalidatePath("/billing/day-close");
    return { ok: true, message: "Day reopened. Payments can be recorded again." };
  } catch (e) {
    return toActionError(e);
  }
}
