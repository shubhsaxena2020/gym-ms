import { and, desc, eq, inArray } from "drizzle-orm";
import type { DB, Executor } from "@/db";
import { membershipFreezes, memberships, members } from "@/db/schema";
import { UserError } from "@/lib/action";
import { addDays, daysBetween, inclusiveDays, maxDate, periodEnd, todayIST } from "@/lib/time";

type M = typeof memberships.$inferSelect;
type Plan = { months: number; days: number; bonusMonths: number; bonusDays: number };

export type EffectiveState = "upcoming" | "active" | "frozen" | "expired" | "cancelled" | "transferred" | "upgraded";

export function planEndDate(plan: Plan, start: string) {
  return periodEnd(start, plan);
}

/** State of one membership on `today` (IST date). */
export function effectiveState(m: Pick<M, "status" | "startDate" | "endDate" | "frozenFrom" | "frozenUntil">, today = todayIST()): EffectiveState {
  if (m.status !== "active") return m.status;
  if (today < m.startDate) return "upcoming";
  if (today > m.endDate) return "expired";
  if (m.frozenFrom && m.frozenUntil && today >= m.frozenFrom && today <= m.frozenUntil) return "frozen";
  return "active";
}

export type MemberStatus = {
  state: "active" | "expiring" | "frozen" | "expired" | "upcoming" | "none";
  current: M | null;
  daysLeft: number | null;
  endDate: string | null;
};

/**
 * Overall status for a member from their gym-access memberships (category "membership").
 * Prefers a running membership, then the latest future one, then the most recent expired.
 */
export function memberStatus(list: M[], today = todayIST(), expiringDays = 7): MemberStatus {
  const access = list.filter((m) => m.category === "membership" && m.status === "active");
  const running = access.filter((m) => m.startDate <= today && m.endDate >= today).sort((a, b) => (a.endDate < b.endDate ? 1 : -1));
  const future = access.filter((m) => m.startDate > today).sort((a, b) => (a.startDate < b.startDate ? -1 : 1));
  // Coverage chains: a renewal that starts the day after the current one keeps the member "active".
  const chainEnd = (m: M) => {
    let end = m.endDate;
    for (const f of future) if (f.startDate <= addDays(end, 1) && f.endDate > end) end = f.endDate;
    return end;
  };
  if (running.length) {
    const cur = running[0];
    const st = effectiveState(cur, today);
    const end = chainEnd(cur);
    const daysLeft = daysBetween(today, end) + 1;
    return { state: st === "frozen" ? "frozen" : daysLeft <= expiringDays ? "expiring" : "active", current: cur, daysLeft, endDate: end };
  }
  if (future.length) return { state: "upcoming", current: future[0], daysLeft: null, endDate: future[0].endDate };
  const past = access.filter((m) => m.endDate < today).sort((a, b) => (a.endDate < b.endDate ? 1 : -1));
  if (past.length) return { state: "expired", current: past[0], daysLeft: daysBetween(past[0].endDate, today) * -1, endDate: past[0].endDate };
  return { state: "none", current: null, daysLeft: null, endDate: null };
}

/** Renewal starts the day after the member's latest access membership ends (or today if lapsed). */
export async function renewalStart(db: Executor, memberId: string, category: M["category"] = "membership", today = todayIST()): Promise<string> {
  const rows = await db
    .select({ endDate: memberships.endDate })
    .from(memberships)
    .where(and(eq(memberships.memberId, memberId), eq(memberships.category, category), eq(memberships.status, "active")))
    .orderBy(desc(memberships.endDate))
    .limit(1);
  if (!rows.length) return today;
  return maxDate(today, addDays(rows[0].endDate, 1));
}

/** Remaining value of a membership (for upgrades): price × remaining days ÷ total days. */
export function remainingCredit(m: Pick<M, "price" | "startDate" | "endDate">, today = todayIST()): number {
  const total = inclusiveDays(m.startDate, m.endDate);
  if (total <= 0 || today > m.endDate) return 0;
  const from = maxDate(today, m.startDate);
  const remaining = inclusiveDays(from, m.endDate);
  return Math.max(0, Math.round((m.price * remaining) / total));
}

async function lockMembership(tx: Executor, id: string): Promise<M> {
  const [m] = await tx.select().from(memberships).where(eq(memberships.id, id)).for("update").limit(1);
  if (!m) throw new UserError("Membership not found.");
  return m;
}

/**
 * Freeze: pauses access for `days` from `start` and extends the end date by the same days.
 * Caps: plan allowance (total days and number of freezes) and the minimum freeze length.
 */
export async function freezeMembership(
  db: DB,
  input: { membershipId: string; start: string; days: number; reason: string; userId: string; minDays: number; today?: string },
) {
  const today = input.today ?? todayIST();
  return db.transaction(async (tx) => {
    const m = await lockMembership(tx, input.membershipId);
    const state = effectiveState(m, today);
    if (m.category !== "membership") throw new UserError("Only gym memberships can be frozen.");
    if (state === "expired" || m.status !== "active") throw new UserError("This membership is not active.");
    if (m.frozenUntil && m.frozenUntil >= today) throw new UserError("This membership already has a freeze. Unfreeze it first.");
    if (!Number.isInteger(input.days) || input.days < input.minDays) throw new UserError(`A freeze must be at least ${input.minDays} days.`);
    if (input.start < today) throw new UserError("A freeze cannot start in the past.");
    if (input.start < m.startDate || input.start > m.endDate) throw new UserError("The freeze must start within the membership period.");
    if (m.freezeCountUsed >= m.freezeCountAllowed) throw new UserError(m.freezeCountAllowed === 0 ? "This plan does not allow freezes." : `Freeze limit reached (${m.freezeCountAllowed} per membership).`);
    const left = m.freezeDaysAllowed - m.freezeDaysUsed;
    if (input.days > left) throw new UserError(`Only ${left} freeze day(s) left on this membership.`);
    const freezeEnd = addDays(input.start, input.days - 1);
    await tx.insert(membershipFreezes).values({ membershipId: m.id, startDate: input.start, plannedDays: input.days, endDate: freezeEnd, reason: input.reason, createdBy: input.userId });
    const [updated] = await tx
      .update(memberships)
      .set({
        endDate: addDays(m.endDate, input.days),
        freezeDaysUsed: m.freezeDaysUsed + input.days,
        freezeCountUsed: m.freezeCountUsed + 1,
        frozenFrom: input.start,
        frozenUntil: freezeEnd,
      })
      .where(eq(memberships.id, m.id))
      .returning();
    return updated;
  });
}

/** Unfreeze early: unused freeze days come back (end date and allowance are reduced accordingly). */
export async function unfreezeMembership(db: DB, input: { membershipId: string; today?: string }) {
  const today = input.today ?? todayIST();
  return db.transaction(async (tx) => {
    const m = await lockMembership(tx, input.membershipId);
    if (!m.frozenFrom || !m.frozenUntil || m.frozenUntil < today) throw new UserError("This membership is not frozen.");
    const [fr] = await tx
      .select()
      .from(membershipFreezes)
      .where(and(eq(membershipFreezes.membershipId, m.id), eq(membershipFreezes.startDate, m.frozenFrom)))
      .orderBy(desc(membershipFreezes.createdAt))
      .limit(1);
    // Days actually frozen: from freeze start up to yesterday (0 if the freeze has not started).
    const used = today <= m.frozenFrom ? 0 : daysBetween(m.frozenFrom, today);
    const unused = inclusiveDays(m.frozenFrom, m.frozenUntil) - used;
    if (fr) await tx.update(membershipFreezes).set({ endedEarlyOn: today }).where(eq(membershipFreezes.id, fr.id));
    const [updated] = await tx
      .update(memberships)
      .set({
        endDate: addDays(m.endDate, -unused),
        freezeDaysUsed: Math.max(0, m.freezeDaysUsed - unused),
        // A freeze cancelled before it starts does not count against the number of freezes.
        freezeCountUsed: used === 0 ? Math.max(0, m.freezeCountUsed - 1) : m.freezeCountUsed,
        frozenFrom: used === 0 ? null : m.frozenFrom,
        frozenUntil: used === 0 ? null : addDays(today, -1),
      })
      .where(eq(memberships.id, m.id))
      .returning();
    return { membership: updated, returnedDays: unused };
  });
}

/**
 * Transfer the remaining period to another member. The recipient gets a new membership from
 * today to the current end date at price 0; the source ends yesterday with status "transferred".
 */
export async function transferMembership(db: DB, input: { membershipId: string; toMemberId: string; userId: string; today?: string }) {
  const today = input.today ?? todayIST();
  return db.transaction(async (tx) => {
    const m = await lockMembership(tx, input.membershipId);
    const state = effectiveState(m, today);
    if (m.status !== "active" || state === "expired") throw new UserError("Only an active membership can be transferred.");
    if (state === "frozen") throw new UserError("Unfreeze the membership before transferring it.");
    if (!m.transferable) throw new UserError("This plan is not transferable.");
    if (m.memberId === input.toMemberId) throw new UserError("Choose a different member to transfer to.");
    const [to] = await tx.select({ id: members.id, deletedAt: members.deletedAt }).from(members).where(eq(members.id, input.toMemberId)).limit(1);
    if (!to || to.deletedAt) throw new UserError("The receiving member was not found.");
    const start = maxDate(today, m.startDate);
    const [created] = await tx
      .insert(memberships)
      .values({
        memberId: input.toMemberId,
        planId: m.planId,
        planName: `${m.planName} (transferred)`,
        category: m.category,
        startDate: start,
        endDate: m.endDate,
        baseEndDate: m.endDate,
        price: 0,
        freezeDaysAllowed: 0,
        freezeCountAllowed: 0,
        transferable: false,
        transferredFromId: m.id,
        branchId: m.branchId,
        createdBy: input.userId,
      })
      .returning();
    // Ends yesterday, or (if it had not started yet) is cancelled outright.
    const endsOn = addDays(today, -1);
    await tx
      .update(memberships)
      .set({ status: "transferred", endDate: endsOn < m.startDate ? m.startDate : endsOn, note: `Transferred on ${today}` })
      .where(eq(memberships.id, m.id));
    return created;
  });
}

/** Marks the old membership as upgraded (ends yesterday). The new one is created by the sale. */
export async function closeForUpgrade(tx: Executor, membershipId: string, today = todayIST()) {
  const [m] = await tx.select().from(memberships).where(eq(memberships.id, membershipId)).for("update").limit(1);
  if (!m || m.status !== "active" || effectiveState(m, today) === "expired") throw new UserError("Only an active membership can be upgraded.");
  const credit = remainingCredit(m, today);
  const endsOn = addDays(today, -1);
  await tx
    .update(memberships)
    .set({ status: "upgraded", endDate: endsOn < m.startDate ? m.startDate : endsOn, frozenFrom: null, frozenUntil: null, note: `Upgraded on ${today}` })
    .where(eq(memberships.id, m.id));
  return { membership: m, credit };
}

/**
 * Cancels memberships (refund/void/manual). If a cancelled membership was an upgrade, the plan it
 * replaced is restored (end date = original end + net freeze days), so the member never loses both.
 */
export async function cancelMemberships(tx: Executor, ids: string[], note: string) {
  if (!ids.length) return;
  const rows = await tx.update(memberships).set({ status: "cancelled", note }).where(inArray(memberships.id, ids)).returning({ upgradedFromId: memberships.upgradedFromId });
  for (const r of rows) {
    if (!r.upgradedFromId) continue;
    const [old] = await tx.select().from(memberships).where(eq(memberships.id, r.upgradedFromId)).limit(1);
    if (old?.status === "upgraded") {
      await tx
        .update(memberships)
        .set({ status: "active", endDate: addDays(old.baseEndDate, old.freezeDaysUsed), note: "Restored after the upgrade was cancelled" })
        .where(eq(memberships.id, old.id));
    }
  }
}
