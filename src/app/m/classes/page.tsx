import type { Metadata } from "next";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { classBookings, classSessions, classTypes, users } from "@/db/schema";
import { requireMember } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { addDays, fmtDate, todayIST, weekday, WEEKDAYS } from "@/lib/time";
import { InlineAction } from "@/components/form";
import { StatusBadge } from "@/components/kit";
import { bookAction, cancelBookingAction } from "@/actions/classes";
import { ensureSessions } from "@/server/classes";

export const metadata: Metadata = { title: "Classes" };

export default async function MemberClasses() {
  const u = await requireMember("/m/classes");
  const db = await getDb();
  const today = todayIST();
  await ensureSessions(db, 14, today);
  const rules = await getSetting(db, "rules");
  const to = addDays(today, rules.classBookingWindowDays);
  const sessions = await db
    .select({ id: classSessions.id, date: classSessions.date, time: classSessions.startTime, startsAt: classSessions.startsAt, capacity: classSessions.capacity, status: classSessions.status, name: classTypes.name, color: classTypes.color, duration: classTypes.durationMin, trainer: users.name })
    .from(classSessions)
    .innerJoin(classTypes, eq(classTypes.id, classSessions.classTypeId))
    .leftJoin(users, eq(users.id, classSessions.trainerId))
    .where(and(gte(classSessions.date, today), lte(classSessions.date, to), eq(classSessions.status, "scheduled"), gte(classSessions.startsAt, new Date())))
    .orderBy(asc(classSessions.startsAt));
  const ids = sessions.map((s) => s.id);
  const [counts, mine] = ids.length
    ? await Promise.all([
        db.select({ sessionId: classBookings.sessionId, n: sql<number>`count(*) filter (where ${classBookings.status} in ('booked','attended'))::int` }).from(classBookings).where(inArray(classBookings.sessionId, ids)).groupBy(classBookings.sessionId),
        db.select({ sessionId: classBookings.sessionId, status: classBookings.status }).from(classBookings).where(and(eq(classBookings.memberId, u.memberId), inArray(classBookings.sessionId, ids))),
      ])
    : [[], []];
  const cm = new Map(counts.map((c) => [c.sessionId, Number(c.n)]));
  const mm = new Map(mine.map((b) => [b.sessionId, b.status]));
  const days = [...new Set(sessions.map((s) => s.date))];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Classes</h1>
        <p className="text-sm text-muted-foreground">
          Book up to {rules.classBookingWindowDays} days ahead · cancel up to {rules.classCancelCutoffHours} h before.
        </p>
      </div>
      {days.length === 0 && <p className="text-sm text-muted-foreground">No upcoming classes.</p>}
      {days.map((d) => (
        <section key={d}>
          <h2 className="mb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
            {d === today ? "Today" : WEEKDAYS[weekday(d)]} · {fmtDate(d)}
          </h2>
          <ul className="space-y-2">
            {sessions
              .filter((s) => s.date === d)
              .map((s) => {
                const booked = cm.get(s.id) ?? 0;
                const my = mm.get(s.id);
                const active = my === "booked" || my === "waitlist";
                const full = booked >= s.capacity;
                return (
                  <li key={s.id} className="flex items-center gap-3 rounded-2xl border bg-white p-3" data-testid="member-class">
                    <span className="h-10 w-1 rounded-full" style={{ background: s.color }} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">
                        {s.time} · {s.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {s.duration} min · {s.trainer ?? "Coach"} · {full ? "Full" : `${s.capacity - booked} spot(s) left`}
                      </p>
                      {active && <StatusBadge status={my!} className="mt-1" />}
                    </div>
                    {active ? (
                      <InlineAction action={cancelBookingAction} fields={{ sessionId: s.id }} label="Cancel" variant="ghost" confirm="Cancel this booking?" />
                    ) : (
                      <InlineAction action={bookAction} fields={{ sessionId: s.id }} label={full ? "Join waitlist" : "Book"} variant={full ? "outline" : "default"} />
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}
