import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { Settings2 } from "lucide-react";
import { getDb } from "@/db";
import { classBookings, classSessions, classTypes, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { addDays, fmtDate, todayIST, weekday, WEEKDAYS } from "@/lib/time";
import { PageHeader } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { ensureSessions } from "@/server/classes";

export const metadata: Metadata = { title: "Classes" };

export default async function ClassesPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const user = await requirePage("classes.view");
  const sp = await searchParams;
  const db = await getDb();
  const today = todayIST();
  const offset = Math.max(-4, Math.min(2, Number(sp.w) || 0));
  const from = addDays(today, offset * 7);
  const to = addDays(from, 6);
  await ensureSessions(db, 14, today);
  const branchId = await activeBranch(user);
  const sessions = await db
    .select({ id: classSessions.id, date: classSessions.date, time: classSessions.startTime, capacity: classSessions.capacity, status: classSessions.status, trainerId: classSessions.trainerId, name: classTypes.name, color: classTypes.color, duration: classTypes.durationMin, trainer: users.name })
    .from(classSessions)
    .innerJoin(classTypes, eq(classTypes.id, classSessions.classTypeId))
    .leftJoin(users, eq(users.id, classSessions.trainerId))
    .where(and(gte(classSessions.date, from), lte(classSessions.date, to), branchId ? eq(classSessions.branchId, branchId) : undefined))
    .orderBy(classSessions.startTime);
  const counts = sessions.length
    ? await db
        .select({ sessionId: classBookings.sessionId, booked: sql<number>`count(*) filter (where ${classBookings.status} in ('booked','attended'))::int`, wait: sql<number>`count(*) filter (where ${classBookings.status} = 'waitlist')::int` })
        .from(classBookings)
        .where(inArray(classBookings.sessionId, sessions.map((s) => s.id)))
        .groupBy(classBookings.sessionId)
    : [];
  const cm = new Map(counts.map((c) => [c.sessionId, c]));
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  return (
    <div>
      <PageHeader
        title="Classes"
        description={`${fmtDate(from)} – ${fmtDate(to)}`}
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href={`?w=${offset - 1}`}>← Previous</Link>
            </Button>
            {offset !== 0 && (
              <Button asChild variant="outline" size="sm">
                <Link href="?w=0">This week</Link>
              </Button>
            )}
            <Button asChild variant="outline" size="sm">
              <Link href={`?w=${offset + 1}`}>Next →</Link>
            </Button>
            {can(user.role, "classes.manage") && (
              <Button asChild size="sm">
                <Link href="/classes/manage">
                  <Settings2 /> Timetable
                </Link>
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-3 md:grid-cols-4 xl:grid-cols-7" data-testid="timetable">
        {days.map((d) => {
          const list = sessions.filter((s) => s.date === d);
          return (
            <div key={d} className={`rounded-xl border p-2 ${d === today ? "border-[var(--brand)] bg-orange-50/30" : "bg-white"}`}>
              <p className="px-1 pb-2 text-xs font-semibold text-zinc-600">
                {WEEKDAYS[weekday(d)]} <span className="font-normal text-muted-foreground">{fmtDate(d).replace(/ \d{4}$/, "")}</span>
              </p>
              <ul className="space-y-2">
                {list.length === 0 && <li className="px-1 py-3 text-xs text-muted-foreground">No classes</li>}
                {list.map((s) => {
                  const c = cm.get(s.id);
                  const booked = Number(c?.booked ?? 0);
                  const full = booked >= s.capacity;
                  return (
                    <li key={s.id}>
                      <Link href={`/classes/${s.id}`} className={`block rounded-lg border-l-4 bg-zinc-50 p-2 hover:bg-zinc-100 ${s.status === "cancelled" ? "opacity-50 line-through" : ""}`} style={{ borderLeftColor: s.color }}>
                        <p className="text-sm font-medium">{s.name}</p>
                        <p className="tabular text-xs text-muted-foreground">
                          {s.time} · {s.duration} min
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{s.trainer ?? "—"}</p>
                        <p className={`tabular mt-1 text-xs font-medium ${full ? "text-red-700" : "text-emerald-700"}`}>
                          {booked}/{s.capacity} {full ? "full" : "booked"}
                          {Number(c?.wait ?? 0) > 0 ? ` · ${c!.wait} waiting` : ""}
                        </p>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
