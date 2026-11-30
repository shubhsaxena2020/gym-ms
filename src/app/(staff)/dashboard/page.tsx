import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, gte, lt } from "drizzle-orm";
import { AlertTriangle, CalendarClock, Cake, IndianRupee, Plus, ScanLine, UserPlus, Users, Wallet } from "lucide-react";
import { getDb } from "@/db";
import { classSessions, classTypes, members, ptSessions } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR, formatINRCompact } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { addDays, fmtDate, istInstant, istTime, todayIST } from "@/lib/time";
import { BarChart, Meter } from "@/components/charts";
import { EmptyState, PageHeader, Section, StatCard, StatusBadge } from "@/components/kit";
import { WaButton } from "@/components/wa";
import { Button } from "@/components/ui/button";
import { churnList, dashboardStats } from "@/server/stats";

export const metadata: Metadata = { title: "Dashboard" };


export default async function DashboardPage() {
  const user = await requirePage("dashboard.view");
  const db = await getDb();
  const branchId = await activeBranch(user);
  const today = todayIST();
  const showMoney = can(user.role, "dashboard.revenue");
  const isTrainer = user.role === "trainer";
  const dayStart = istInstant(today, "00:00");
  const dayEnd = istInstant(addDays(today, 1), "00:00");
  const [s, churn, myPt, classesToday] = await Promise.all([
    dashboardStats(db, branchId, today),
    can(user.role, "members.view") ? churnList(db, branchId, today) : Promise.resolve([]),
    isTrainer
      ? db
          .select({ id: ptSessions.id, at: ptSessions.scheduledAt, status: ptSessions.status, name: members.name, memberId: members.id })
          .from(ptSessions)
          .innerJoin(members, eq(members.id, ptSessions.memberId))
          .where(and(eq(ptSessions.trainerId, user.id), gte(ptSessions.scheduledAt, dayStart), lt(ptSessions.scheduledAt, dayEnd)))
          .orderBy(asc(ptSessions.scheduledAt))
      : Promise.resolve([]),
    db
      .select({ id: classSessions.id, time: classSessions.startTime, name: classTypes.name, color: classTypes.color, capacity: classSessions.capacity, trainerId: classSessions.trainerId })
      .from(classSessions)
      .innerJoin(classTypes, eq(classTypes.id, classSessions.classTypeId))
      .where(and(eq(classSessions.date, today), eq(classSessions.status, "scheduled"), branchId ? eq(classSessions.branchId, branchId) : undefined))
      .orderBy(asc(classSessions.startTime)),
  ]);
  const atRisk = churn.filter((c) => c.risk.level !== "low" && (!isTrainer || c.trainerId === user.id)).slice(0, 6);
  const myClasses = isTrainer ? classesToday.filter((c) => c.trainerId === user.id) : classesToday;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Good ${Number(istTime().slice(0, 2)) < 12 ? "morning" : Number(istTime().slice(0, 2)) < 17 ? "afternoon" : "evening"}, ${user.name.split(" ")[0]}`}
        description={`Here's ${fmtDate(today)} at a glance.`}
        actions={
          can(user.role, "members.edit") && (
            <>
              <Button asChild variant="outline">
                <Link href="/attendance">
                  <ScanLine /> Check in
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/leads?new=1">
                  <UserPlus /> Add lead
                </Link>
              </Button>
              <Button asChild>
                <Link href="/members/new">
                  <Plus /> New member
                </Link>
              </Button>
            </>
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active members" value={s.activeMembers} sub={`${s.newMembersMonth} joined this month`} icon={Users} href="/members?status=active" testId="kpi-active" />
        <StatCard label="Check-ins today" value={s.checkinsToday} sub={`${s.onFloor} on the floor now`} icon={ScanLine} href="/attendance" testId="kpi-checkins" />
        {showMoney ? (
          <StatCard label="Collected today" value={formatINR(s.collectedToday)} sub={`${formatINRCompact(s.collectedMonth)} this month`} icon={IndianRupee} tone="good" href="/billing" testId="kpi-collected" />
        ) : (
          <StatCard label="Renewals due (7 days)" value={s.renewals.length} sub="Remind them on WhatsApp" icon={CalendarClock} tone="warn" href="/messages" />
        )}
        {showMoney ? (
          <StatCard label="Pending dues" value={formatINR(s.dues)} sub={`${s.duesCount} invoice(s)`} icon={Wallet} tone={s.dues > 0 ? "bad" : "default"} href="/billing?status=due" testId="kpi-dues" />
        ) : (
          <StatCard label="Follow-ups due" value={s.followUpsDue} sub={`${s.newLeads} new lead(s) this week`} icon={UserPlus} href="/leads" />
        )}
      </div>

      {showMoney && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Renewals due (7 days)" value={s.renewals.length} icon={CalendarClock} tone="warn" href="/messages" />
          <StatCard label="Follow-ups due" value={s.followUpsDue} sub={`${s.newLeads} new lead(s) this week`} icon={UserPlus} href="/leads" />
          <StatCard label="At-risk members" value={churn.filter((c) => c.risk.level === "high").length} sub="High churn risk" icon={AlertTriangle} tone="bad" href="/reports#churn" />
          <StatCard label="Birthdays today" value={s.birthdays.length} icon={Cake} href="/messages?list=birthday" />
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {showMoney && (
            <Section title="Collections — last 30 days" description={`Total ${formatINR(s.revenue30.reduce((a, b) => a + b.value, 0))}`}>
              <BarChart ariaLabel="Daily collections for the last 30 days" data={s.revenue30.map((d) => ({ label: fmtDate(d.date).replace(/ \d{4}$/, ""), value: d.value }))} format={(v) => formatINR(v)} />
            </Section>
          )}
          <Section title="Visits — last 30 days" description="Daily check-ins">
            <BarChart ariaLabel="Daily check-ins for the last 30 days" color="var(--brand-2)" data={s.visits30.map((d) => ({ label: fmtDate(d.date).replace(/ \d{4}$/, ""), value: d.value }))} />
          </Section>
          <Section title="Churn risk" description="Explainable score from attendance drift, expiry, dues and PT usage" actions={<Link href="/reports#churn" className="text-xs font-medium underline">See all</Link>}>
            {atRisk.length === 0 ? (
              <EmptyState title="No members at risk right now" />
            ) : (
              <ul className="divide-y" data-testid="churn-list">
                {atRisk.map((c) => (
                  <li key={c.memberId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <Link href={`/members/${c.memberId}`} className="font-medium text-zinc-900 hover:underline">
                        {c.name}
                      </Link>{" "}
                      <StatusBadge status={c.risk.level} label={`${c.risk.score} · ${c.risk.level}`} />
                      <p className="mt-0.5 text-xs text-muted-foreground">{c.risk.reasons.slice(0, 2).join(" · ")}</p>
                      <p className="text-xs text-zinc-700">→ {c.risk.action}</p>
                    </div>
                    {can(user.role, "messages.send") && <WaButton member={c.memberId} template={c.endDate && c.endDate < today ? "expired" : (c.lastVisit ?? "") < addDays(today, -6) ? "inactive" : "renewal"} />}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Floor right now">
            <Meter value={s.onFloor} max={s.capacity || 1} label="People in the gym (last 3 h)" />
          </Section>
          {isTrainer && (
            <Section title="My PT sessions today">
              {myPt.length === 0 ? (
                <p className="text-sm text-muted-foreground">No sessions scheduled today.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {myPt.map((p) => (
                    <li key={p.id} className="flex items-center justify-between py-2">
                      <span>
                        <span className="tabular font-medium">{istTime(p.at)}</span> · <Link href={`/members/${p.memberId}`} className="hover:underline">{p.name}</Link>
                      </span>
                      <StatusBadge status={p.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
          <Section title={isTrainer ? "My classes today" : "Classes today"} actions={<Link href="/classes" className="text-xs font-medium underline">Timetable</Link>}>
            {myClasses.length === 0 ? (
              <p className="text-sm text-muted-foreground">No classes today.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {myClasses.map((c) => (
                  <li key={c.id}>
                    <Link href={`/classes/${c.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-zinc-50">
                      <span className="size-2.5 rounded-full" style={{ background: c.color }} />
                      <span className="tabular w-12 font-medium">{c.time}</span>
                      <span className="flex-1">{c.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          {!isTrainer && (
            <Section title="Renewals due this week" actions={<Link href="/messages" className="text-xs font-medium underline">All</Link>}>
              {s.renewals.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nobody is due this week.</p>
              ) : (
                <ul className="divide-y text-sm" data-testid="renewals-list">
                  {s.renewals.slice(0, 8).map((r) => (
                    <li key={r.memberId} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <Link href={`/members/${r.memberId}`} className="font-medium hover:underline">
                          {r.name}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {r.planName} · {r.daysLeft === 0 ? "ends today" : `${r.daysLeft} day(s) left`}
                        </p>
                      </div>
                      {can(user.role, "messages.send") && <WaButton member={r.memberId} template="renewal" label="Remind" />}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
          {s.birthdays.length > 0 && !isTrainer && (
            <Section title="Birthdays today 🎂">
              <ul className="divide-y text-sm">
                {s.birthdays.map((b) => (
                  <li key={b.id} className="flex items-center justify-between py-2">
                    <span>
                      {b.name} <span className="text-xs text-muted-foreground">{formatPhone(b.phone)}</span>
                    </span>
                    {can(user.role, "messages.send") && <WaButton member={b.id} template="birthday" label="Wish" />}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
