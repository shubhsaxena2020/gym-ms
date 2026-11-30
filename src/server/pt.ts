import { and, eq } from "drizzle-orm";
import type { DB } from "@/db";
import { memberships, ptSessions } from "@/db/schema";
import { UserError } from "@/lib/action";
import { istDate } from "@/lib/time";
import { effectiveState } from "./memberships";

/** Commission for one completed session = package price / sessions x trainer % (snapshot at sale). */
export function sessionCommission(price: number, sessionsTotal: number, pct: number) {
  if (sessionsTotal <= 0) return 0;
  return Math.round((price / sessionsTotal) * (pct / 100));
}

type Actor = { id: string; role: string };

export async function schedulePtSession(db: DB, input: { membershipId: string; at: Date; trainerId?: string | null; actor: Actor }) {
  const [m] = await db.select().from(memberships).where(eq(memberships.id, input.membershipId)).limit(1);
  if (!m || m.category !== "pt") throw new UserError("PT package not found.");
  const trainerId = input.trainerId || m.trainerId;
  if (!trainerId) throw new UserError("No trainer assigned.");
  if (input.actor.role === "trainer" && trainerId !== input.actor.id) throw new UserError("You can only schedule your own clients.");
  const st = effectiveState(m, istDate(input.at));
  if (st !== "active") throw new UserError("The PT package is not active on that date.");
  const [row] = await db.insert(ptSessions).values({ membershipId: m.id, memberId: m.memberId, trainerId, scheduledAt: input.at }).returning();
  return row;
}

/**
 * Completes a scheduled session (or logs one directly). The package row is locked so a package
 * can never go past its session count, even with two devices tapping "complete" at once.
 */
export async function completePtSession(
  db: DB,
  input: { sessionId?: string; membershipId?: string; notes: string; actor: Actor; status?: "completed" | "no_show" },
) {
  const status = input.status ?? "completed";
  return db.transaction(async (tx) => {
    let session = input.sessionId ? (await tx.select().from(ptSessions).where(eq(ptSessions.id, input.sessionId)).limit(1))[0] : undefined;
    if (input.sessionId && !session) throw new UserError("Session not found.");
    const membershipId = session?.membershipId ?? input.membershipId;
    if (!membershipId) throw new UserError("Session not found.");
    const [m] = await tx.select().from(memberships).where(eq(memberships.id, membershipId)).for("update").limit(1);
    if (!m || m.category !== "pt") throw new UserError("PT package not found.");
    const trainerId = session?.trainerId ?? m.trainerId;
    if (input.actor.role === "trainer" && trainerId !== input.actor.id) throw new UserError("You can only update your own clients' sessions.");
    if (session && session.status !== "scheduled") throw new UserError("This session is already closed.");
    if (m.status !== "active") throw new UserError("This PT package is not active.");
    if (status === "completed" && m.sessionsUsed >= m.sessionsTotal) throw new UserError("All sessions in this package are used.");
    const commission = status === "completed" ? sessionCommission(m.price, m.sessionsTotal, m.commissionPct) : 0;
    const now = new Date();
    if (session) {
      [session] = await tx
        .update(ptSessions)
        .set({ status, completedAt: now, notes: input.notes.slice(0, 500), commission })
        .where(and(eq(ptSessions.id, session.id), eq(ptSessions.status, "scheduled")))
        .returning();
      if (!session) throw new UserError("This session is already closed.");
    } else {
      if (!trainerId) throw new UserError("No trainer assigned.");
      [session] = await tx
        .insert(ptSessions)
        .values({ membershipId: m.id, memberId: m.memberId, trainerId, scheduledAt: now, status, completedAt: now, notes: input.notes.slice(0, 500), commission })
        .returning();
    }
    if (status === "completed") await tx.update(memberships).set({ sessionsUsed: m.sessionsUsed + 1 }).where(eq(memberships.id, m.id));
    return session;
  });
}

export async function cancelPtSession(db: DB, input: { sessionId: string; actor: Actor }) {
  const [s] = await db.select().from(ptSessions).where(eq(ptSessions.id, input.sessionId)).limit(1);
  if (!s || s.status !== "scheduled") throw new UserError("Only a scheduled session can be cancelled.");
  if (input.actor.role === "trainer" && s.trainerId !== input.actor.id) throw new UserError("You can only update your own clients' sessions.");
  await db.update(ptSessions).set({ status: "cancelled" }).where(eq(ptSessions.id, s.id));
}
