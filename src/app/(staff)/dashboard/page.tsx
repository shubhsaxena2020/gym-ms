import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, gte, lt } from "drizzle-orm";
import { CalendarClock, IndianRupee, ScanLine, UserPlus, Users, Wallet } from "lucide-react";
import { getDb } from "@/db";
import { classSessions, classTypes, members, ptSessions } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR, formatINRCompact } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { addDays, fmtDate, istInstant, istTime, todayIST } from "@/lib/time";
import { quickActionsFor } from "@/lib/quick-actions";
import { Meter } from "@/components/charts";
import { StatusBadge } from "@/components/kit";
import { ActionBar, AttentionList, DCard, Fold, KpiCard, PrimaryCta, QuickLinks, secondaryBtn, SectionTitle, TrendChart, type AttentionRow } from "@/components/dashboard-kit";
import { WaButton } from "@/components/wa";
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
  const allAtRisk = churn.filter((c) => c.risk.level !== "low" && (!isTrainer || c.trainerId === user.id));
  const atRisk = allAtRisk.slice(0, 6);
  const myClasses = isTrainer ? classesToday.filter((c) => c.trainerId === user.id) : classesToday;

  const highRisk = churn.filter((c) => c.risk.level === "high" && (!isTrainer || c.trainerId === user.id)).length;
  const shortDate = (d: string) => fmtDate(d).replace(/ \d{4}$/, "");
  const series = showMoney ? s.revenue30 : s.visits30;
  const points = series.map((d) => ({ x: shortDate(d.date), y: d.value }));
  const actions = quickActionsFor(user.role);
  const primary = actions[0];
  // Stake shown on CTA hover: only numbers this page already loads, already role-scoped. No number, no stake.
  const stake =
    primary?.id === "new-member" && s.newMembersMonth > 0
      ? `${s.newMembersMonth} joined this month`
      : primary?.id === "my-pt" && myPt.length > 0
        ? `${myPt.length} session${myPt.length === 1 ? "" : "s"} today`
        : undefined;
  const secondaryActions = actions.slice(1, 4);
  const attention: AttentionRow[] = [
    ...(showMoney && s.dues > 0 ? [{ key: "dues", label: `${s.duesCount} invoice${s.duesCount === 1 ? "" : "s"} with dues pending`, meta: formatINR(s.dues), bad: true, href: "/billing?status=due" }] : []),
    ...(s.renewals.length ? [{ key: "renew", label: `${s.renewals.length} renewal${s.renewals.length === 1 ? "" : "s"} due in 7 days`, meta: "Renewals", href: "/messages" }] : []),
    ...(highRisk ? [{ key: "risk", label: `${highRisk} member${highRisk === 1 ? "" : "s"} at high churn risk`, meta: "Reports", bad: true, href: "/reports#churn" }] : []),
    ...(s.followUpsDue ? [{ key: "fu", label: `${s.followUpsDue} lead follow-up${s.followUpsDue === 1 ? "" : "s"} due`, meta: `${s.newLeads} new this week`, href: "/leads" }] : []),
    ...(s.birthdays.length && !isTrainer ? [{ key: "bday", label: `${s.birthdays.length} birthday${s.birthdays.length === 1 ? "" : "s"} today`, meta: "Today", href: "/messages?list=birthday" }] : []),
  ];
  const links = [
    { href: "/members", label: "Members", show: can(user.role, "members.view") },
    { href: "/billing", label: "Billing", show: can(user.role, "billing.view") },
    { href: "/classes", label: "Classes", show: can(user.role, "classes.view") },
    { href: "/pt", label: "Personal training", show: can(user.role, "pt.view") },
    { href: "/leads", label: "Leads", show: can(user.role, "leads.view") },
    { href: "/reports", label: "Reports", show: can(user.role, "reports.view") },
  ].filter((l) => l.show);

  return (
    <div className="space-y-4">
      <ActionBar
        title="Dashboard"
        subtitle={fmtDate(today)}
        secondary={secondaryActions.map((a) => (
          <Link key={a.id} href={a.href} className={secondaryBtn}>{a.label}</Link>
        ))}
        primary={primary && <PrimaryCta href={primary.href} label={primary.label} stake={stake} />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Active members" value={s.activeMembers} context={`${s.newMembersMonth} joined this month`} tone={s.newMembersMonth > 0 ? "good" : "muted"} icon={Users} href="/members?status=active" testId="kpi-active" />
        <KpiCard label="Check-ins today" value={s.checkinsToday} context={`${s.onFloor} on the floor now`} icon={ScanLine} href="/attendance" testId="kpi-checkins" />
        {showMoney ? (
          <KpiCard label="Collected today" value={formatINR(s.collectedToday)} context={`${formatINRCompact(s.collectedMonth)} this month`} tone={s.collectedToday > 0 ? "good" : "muted"} icon={IndianRupee} href="/billing" testId="kpi-collected" />
        ) : (
          <KpiCard label="Renewals due (7 days)" value={s.renewals.length} context="Remind them on WhatsApp" tone={s.renewals.length ? "warn" : "muted"} icon={CalendarClock} href="/messages" />
        )}
        {showMoney ? (
          <KpiCard label="Pending dues" value={formatINR(s.dues)} context={`${s.duesCount} invoice${s.duesCount === 1 ? "" : "s"}`} tone={s.dues > 0 ? "bad" : "muted"} icon={Wallet} href="/billing?status=due" testId="kpi-dues" />
        ) : (
          <KpiCard label="Follow-ups due" value={s.followUpsDue} context={`${s.newLeads} new lead${s.newLeads === 1 ? "" : "s"} this week`} icon={UserPlus} href="/leads" />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <DCard className="lg:col-span-3">
          <SectionTitle meta="Last 30 days">{showMoney ? "Collections" : "Visits"}</SectionTitle>
          <TrendChart points={points} label={showMoney ? "Daily collections for the last 30 days" : "Daily check-ins for the last 30 days"} format={showMoney ? (v) => formatINRCompact(v) : undefined} />
        </DCard>
        <DCard className="lg:col-span-2">
          <SectionTitle meta={attention.length ? `${attention.length} open` : undefined}>Needs attention</SectionTitle>
          <AttentionList rows={attention} />
        </DCard>
      </div>

      <QuickLinks links={links} />

      <div className="space-y-2">
        {isTrainer && (
          <Fold title="My PT sessions today" summary={myPt.length ? `${myPt.length} session${myPt.length === 1 ? "" : "s"}` : "none scheduled"}>
            {myPt.length === 0 ? (
              <p className="py-4 text-[13px] text-zinc-600">No sessions scheduled today.</p>
            ) : (
              <ul className="divide-y text-[13px]">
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
          </Fold>
        )}
        <Fold title={isTrainer ? "My classes today" : "Classes today"} summary={myClasses.length ? `${myClasses.length} scheduled` : "none today"}>
          {myClasses.length === 0 ? (
            <p className="py-4 text-[13px] text-zinc-600">No classes today.</p>
          ) : (
            <ul className="space-y-1 py-2 text-[13px]">
              {myClasses.map((c) => (
                <li key={c.id}>
                  <Link href={`/classes/${c.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-zinc-50">
                    <span className="tabular w-12 font-medium">{c.time}</span>
                    <span className="flex-1">{c.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Fold>
        {!isTrainer && (
          <Fold title="Renewals due this week" summary={s.renewals.length ? `${s.renewals.length} member${s.renewals.length === 1 ? "" : "s"}` : "nobody due"}>
            {s.renewals.length === 0 ? (
              <p className="py-4 text-[13px] text-zinc-600">Nobody is due this week.</p>
            ) : (
              <ul className="divide-y text-[13px]" data-testid="renewals-list">
                {s.renewals.slice(0, 8).map((r) => (
                  <li key={r.memberId} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <Link href={`/members/${r.memberId}`} className="font-medium hover:underline">{r.name}</Link>
                      <p className="text-zinc-600">{r.planName} · {r.daysLeft === 0 ? "ends today" : `${r.daysLeft} day(s) left`}</p>
                    </div>
                    {can(user.role, "messages.send") && <WaButton member={r.memberId} template="renewal" label="Remind" />}
                  </li>
                ))}
              </ul>
            )}
          </Fold>
        )}
        <Fold title="Churn risk" summary={atRisk.length ? `${allAtRisk.length} member${allAtRisk.length === 1 ? "" : "s"} at risk${allAtRisk.length > atRisk.length ? `, top ${atRisk.length} shown` : ""}` : "no members at risk"}>
          {atRisk.length === 0 ? (
            <p className="py-4 text-[13px] text-zinc-600">No members at risk right now.</p>
          ) : (
            <ul className="divide-y text-[13px]" data-testid="churn-list">
              {atRisk.map((c) => (
                <li key={c.memberId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link href={`/members/${c.memberId}`} className="font-medium text-zinc-900 hover:underline">{c.name}</Link>{" "}
                    <StatusBadge status={c.risk.level} label={`${c.risk.score} · ${c.risk.level}`} />
                    <p className="mt-0.5 text-zinc-600">{c.risk.reasons.slice(0, 2).join(" · ")}</p>
                    <p className="text-zinc-700">→ {c.risk.action}</p>
                  </div>
                  {can(user.role, "messages.send") && <WaButton member={c.memberId} template={c.endDate && c.endDate < today ? "expired" : (c.lastVisit ?? "") < addDays(today, -6) ? "inactive" : "renewal"} />}
                </li>
              ))}
            </ul>
          )}
        </Fold>
        {s.birthdays.length > 0 && !isTrainer && (
          <Fold title="Birthdays today" summary={`${s.birthdays.length} member${s.birthdays.length === 1 ? "" : "s"}`}>
            <ul className="divide-y text-[13px]">
              {s.birthdays.map((b) => (
                <li key={b.id} className="flex items-center justify-between py-2">
                  <span>{b.name} <span className="text-zinc-600">{formatPhone(b.phone)}</span></span>
                  {can(user.role, "messages.send") && <WaButton member={b.id} template="birthday" label="Wish" />}
                </li>
              ))}
            </ul>
          </Fold>
        )}
        <Fold title="Floor right now" summary={`${s.onFloor} of ${s.capacity || "—"} capacity`}>
          <div className="py-3">
            <Meter value={s.onFloor} max={s.capacity || 1} label="People in the gym (last 3 h)" />
          </div>
        </Fold>
      </div>
    </div>
  );
}
