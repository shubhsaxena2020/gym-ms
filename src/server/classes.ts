import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { nextCounter, type DB } from "@/db";
import { classBookings, classSessions, classSlots, counters, memberships } from "@/db/schema";
import { UserError } from "@/lib/action";
import { addDays, istInstant, todayIST, weekday } from "@/lib/time";
import { memberStatus } from "./memberships";

/**
 * Materialises class sessions from the weekly timetable for the next N days. Idempotent
 * (unique slot+date), and skipped entirely when the window was already generated today.
 */
export async function ensureSessions(db: DB, days = 14, today = todayIST()) {
  const key = `classes:generated:${today}:${days}`;
  const [done] = await db.select({ v: counters.value }).from(counters).where(eq(counters.key, key)).limit(1);
  if (done) return 0;
  const slots = await db.select().from(classSlots).where(eq(classSlots.active, true));
  const values: (typeof classSessions.$inferInsert)[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    const wd = weekday(date);
    for (const s of slots.filter((x) => x.weekday === wd)) {
      values.push({ id: sessionId(s.id, date), classTypeId: s.classTypeId, slotId: s.id, branchId: s.branchId, trainerId: s.trainerId, date, startTime: s.startTime, startsAt: istInstant(date, s.startTime), capacity: s.capacity });
    }
  }
  if (values.length) await db.insert(classSessions).values(values).onConflictDoNothing({ target: [classSessions.slotId, classSessions.date] });
  await nextCounter(db, key);
  return values.length;
}

/** Stable id per (slot, date) so every server instance agrees on the same class session. */
function sessionId(slotId: string, date: string) {
  const h = createHash("sha256").update(`${slotId}:${date}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Forces regeneration (after timetable edits). */
export async function invalidateGenerated(db: DB) {
  await db.delete(counters).where(sql`${counters.key} like 'classes:generated:%'`);
}

export type BookResult = { status: "booked" | "waitlist"; position?: number };

/**
 * Books a member into a session. The session row is locked so two last-seat bookings cannot
 * both succeed; extra bookings go to the waitlist.
 */
export async function bookClass(db: DB, input: { sessionId: string; memberId: string; requireMembership: boolean; now?: Date; windowDays: number }): Promise<BookResult> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(classSessions).where(eq(classSessions.id, input.sessionId)).for("update").limit(1);
    if (!s || s.status !== "scheduled") throw new UserError("This class is not available.");
    if (s.startsAt.getTime() <= now.getTime()) throw new UserError("This class has already started.");
    if (s.startsAt.getTime() - now.getTime() > (input.windowDays + 1) * 86400_000) throw new UserError(`Bookings open ${input.windowDays} days before the class.`);
    if (input.requireMembership) {
      const ms = await tx.select().from(memberships).where(eq(memberships.memberId, input.memberId));
      const st = memberStatus(ms, s.date);
      if (!(st.state === "active" || st.state === "expiring")) throw new UserError("An active membership is needed on the class date.");
    }
    const [existing] = await tx.select().from(classBookings).where(and(eq(classBookings.sessionId, s.id), eq(classBookings.memberId, input.memberId))).limit(1);
    if (existing && (existing.status === "booked" || existing.status === "waitlist" || existing.status === "attended")) throw new UserError("Already booked for this class.");
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(classBookings)
      .where(and(eq(classBookings.sessionId, s.id), sql`${classBookings.status} in ('booked','attended')`));
    const status = Number(n) < s.capacity ? "booked" : "waitlist";
    if (existing) await tx.update(classBookings).set({ status, updatedAt: now, createdAt: now }).where(eq(classBookings.id, existing.id));
    else await tx.insert(classBookings).values({ sessionId: s.id, memberId: input.memberId, status, createdAt: now, updatedAt: now });
    if (status === "waitlist") {
      const [{ p }] = await tx.select({ p: sql<number>`count(*)::int` }).from(classBookings).where(and(eq(classBookings.sessionId, s.id), eq(classBookings.status, "waitlist")));
      return { status, position: Number(p) };
    }
    return { status };
  });
}

/** Cancels a booking; a freed seat goes to the first person on the waitlist. */
export async function cancelBooking(db: DB, input: { sessionId: string; memberId: string; cutoffHours: number | null; now?: Date }) {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(classSessions).where(eq(classSessions.id, input.sessionId)).for("update").limit(1);
    if (!s) throw new UserError("Class not found.");
    const [b] = await tx.select().from(classBookings).where(and(eq(classBookings.sessionId, s.id), eq(classBookings.memberId, input.memberId))).limit(1);
    if (!b || (b.status !== "booked" && b.status !== "waitlist")) throw new UserError("No active booking to cancel.");
    if (input.cutoffHours != null && b.status === "booked" && s.startsAt.getTime() - now.getTime() < input.cutoffHours * 3600_000)
      throw new UserError(`Bookings can be cancelled up to ${input.cutoffHours} hour(s) before the class. Please contact the desk.`);
    await tx.update(classBookings).set({ status: "cancelled", updatedAt: now }).where(eq(classBookings.id, b.id));
    let promoted: string | null = null;
    if (b.status === "booked") {
      const [next] = await tx
        .select()
        .from(classBookings)
        .where(and(eq(classBookings.sessionId, s.id), eq(classBookings.status, "waitlist")))
        .orderBy(asc(classBookings.createdAt))
        .limit(1);
      if (next) {
        await tx.update(classBookings).set({ status: "booked", updatedAt: now }).where(eq(classBookings.id, next.id));
        promoted = next.memberId;
      }
    }
    return { promoted };
  });
}

export async function markAttendance(db: DB, input: { sessionId: string; memberId: string; attended: boolean }) {
  const r = await db
    .update(classBookings)
    .set({ status: input.attended ? "attended" : "no_show", updatedAt: new Date() })
    .where(and(eq(classBookings.sessionId, input.sessionId), eq(classBookings.memberId, input.memberId), sql`${classBookings.status} in ('booked','attended','no_show')`))
    .returning({ id: classBookings.id });
  if (!r.length) throw new UserError("Booking not found.");
}

export async function sessionsBetween(db: DB, from: string, to: string, branchId: string | null) {
  return db
    .select()
    .from(classSessions)
    .where(and(gte(classSessions.date, from), lte(classSessions.date, to), branchId ? eq(classSessions.branchId, branchId) : undefined))
    .orderBy(asc(classSessions.startsAt));
}
