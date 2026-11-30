import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { classBookings, classSessions, classTypes, members, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatPhone } from "@/lib/phone";
import { fmtDate, nowMs } from "@/lib/time";
import { ActionForm, InlineAction, SubmitButton } from "@/components/form";
import { Avatar, PageHeader, Section, StatusBadge } from "@/components/kit";
import { MemberPicker } from "@/components/member-picker";
import { attendanceAction, bookAction, cancelBookingAction, cancelSessionAction } from "@/actions/classes";

export const metadata: Metadata = { title: "Class" };

export default async function ClassSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("classes.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [[s], roster] = await Promise.all([
    db.select({ s: classSessions, name: classTypes.name, color: classTypes.color, duration: classTypes.durationMin, trainer: users.name }).from(classSessions).innerJoin(classTypes, eq(classTypes.id, classSessions.classTypeId)).leftJoin(users, eq(users.id, classSessions.trainerId)).where(eq(classSessions.id, id)).limit(1),
    db.select({ b: classBookings, name: members.name, phone: members.phone, code: members.code, photo: members.photo }).from(classBookings).innerJoin(members, eq(members.id, classBookings.memberId)).where(eq(classBookings.sessionId, id)).orderBy(asc(classBookings.createdAt)),
  ]);
  if (!s) notFound();
  const active = roster.filter((r) => r.b.status !== "cancelled");
  const booked = active.filter((r) => r.b.status === "booked" || r.b.status === "attended" || r.b.status === "no_show");
  const waitlist = active.filter((r) => r.b.status === "waitlist");
  const canMark = can(user.role, "classes.attendance") && (user.role !== "trainer" || s.s.trainerId === user.id);
  const started = s.s.startsAt.getTime() <= nowMs();
  return (
    <div className="max-w-4xl">
      <PageHeader
        title={`${s.name} · ${s.s.startTime}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {fmtDate(s.s.date)} · {s.duration} min · {s.trainer ?? "No trainer"} · {booked.length}/{s.s.capacity} booked {s.s.status === "cancelled" && <StatusBadge status="cancelled" />}
          </span>
        }
        back={{ href: "/classes", label: "Classes" }}
        actions={can(user.role, "classes.manage") && s.s.status === "scheduled" && <InlineAction action={cancelSessionAction} fields={{ sessionId: id }} label="Cancel class" variant="destructive" confirm="Cancel this class for everyone?" />}
      />
      {can(user.role, "classes.book") && s.s.status === "scheduled" && !started && (
        <Section title="Book a member" className="mb-6">
          <ActionForm action={bookAction} className="flex flex-col gap-2 sm:flex-row" resetOnSuccess>
            <input type="hidden" name="sessionId" value={id} />
            <div className="flex-1">
              <MemberPicker />
            </div>
            <SubmitButton>Book</SubmitButton>
          </ActionForm>
          <p className="mt-2 text-xs text-muted-foreground">When the class is full, bookings go to the waitlist and are promoted automatically when someone cancels.</p>
        </Section>
      )}
      <Section title={`Roster (${booked.length})`}>
        {booked.length === 0 ? (
          <p className="text-sm text-muted-foreground">No bookings yet.</p>
        ) : (
          <ul className="divide-y" data-testid="roster">
            {booked.map((r) => (
              <li key={r.b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/members/${r.b.memberId}`} className="flex items-center gap-3">
                  <Avatar name={r.name} photo={r.photo} size={32} />
                  <span>
                    <span className="block text-sm font-medium">{r.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {r.code} · {formatPhone(r.phone)}
                    </span>
                  </span>
                </Link>
                <span className="flex items-center gap-2">
                  <StatusBadge status={r.b.status} />
                  {canMark && (
                    <>
                      <InlineAction action={attendanceAction} fields={{ sessionId: id, memberId: r.b.memberId, attended: "1" }} label="Present" />
                      <InlineAction action={attendanceAction} fields={{ sessionId: id, memberId: r.b.memberId, attended: "0" }} label="No-show" variant="ghost" />
                    </>
                  )}
                  {can(user.role, "classes.book") && r.b.status === "booked" && !started && <InlineAction action={cancelBookingAction} fields={{ sessionId: id, memberId: r.b.memberId }} label="Cancel" variant="ghost" />}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {waitlist.length > 0 && (
        <Section title={`Waitlist (${waitlist.length})`} className="mt-6">
          <ol className="divide-y text-sm">
            {waitlist.map((r, i) => (
              <li key={r.b.id} className="flex items-center justify-between py-2">
                <span>
                  #{i + 1} {r.name}
                </span>
                {can(user.role, "classes.book") && <InlineAction action={cancelBookingAction} fields={{ sessionId: id, memberId: r.b.memberId }} label="Remove" variant="ghost" />}
              </li>
            ))}
          </ol>
        </Section>
      )}
    </div>
  );
}
