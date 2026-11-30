import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, gte, lt, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { getDb } from "@/db";
import { members, memberships, ptSessions, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { addDays, fmtDate, istInstant, istTime, istDate, todayIST } from "@/lib/time";
import { ActionForm, InlineAction, SubmitButton } from "@/components/form";
import { EmptyState, PageHeader, Section, StatCard, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cancelPtAction, completePtAction, schedulePtAction } from "@/actions/pt";
import { sessionCommission } from "@/server/pt";

export const metadata: Metadata = { title: "Personal training" };

export default async function PtPage({ searchParams }: { searchParams: Promise<{ trainer?: string }> }) {
  const user = await requirePage("pt.view");
  const sp = await searchParams;
  const db = await getDb();
  const today = todayIST();
  const isTrainer = user.role === "trainer";
  const trainerId = isTrainer ? user.id : sp.trainer && /^[0-9a-f-]{36}$/.test(sp.trainer) ? sp.trainer : null;
  const monthStart = istInstant(today.slice(0, 8) + "01", "00:00");
  const [packages, upcoming, commission, trainers] = await Promise.all([
    db
      .select({ m: memberships, name: members.name, code: members.code, trainer: users.name })
      .from(memberships)
      .innerJoin(members, eq(members.id, memberships.memberId))
      .leftJoin(users, eq(users.id, memberships.trainerId))
      .where(and(eq(memberships.category, "pt"), eq(memberships.status, "active"), gte(memberships.endDate, today), trainerId ? eq(memberships.trainerId, trainerId) : undefined))
      .orderBy(asc(memberships.endDate)),
    db
      .select({ s: ptSessions, name: members.name, trainer: users.name })
      .from(ptSessions)
      .innerJoin(members, eq(members.id, ptSessions.memberId))
      .innerJoin(users, eq(users.id, ptSessions.trainerId))
      .where(and(eq(ptSessions.status, "scheduled"), gte(ptSessions.scheduledAt, istInstant(addDays(today, -2), "00:00")), lt(ptSessions.scheduledAt, istInstant(addDays(today, 8), "00:00")), trainerId ? eq(ptSessions.trainerId, trainerId) : undefined))
      .orderBy(asc(ptSessions.scheduledAt)),
    db
      .select({ trainerId: ptSessions.trainerId, name: users.name, sessions: sql<number>`count(*)::int`, total: sql<number>`coalesce(sum(${ptSessions.commission}),0)::int` })
      .from(ptSessions)
      .innerJoin(users, eq(users.id, ptSessions.trainerId))
      .where(and(eq(ptSessions.status, "completed"), gte(ptSessions.completedAt, monthStart), trainerId ? eq(ptSessions.trainerId, trainerId) : undefined))
      .groupBy(ptSessions.trainerId, users.name),
    db.select({ id: users.id, name: users.name, pct: users.commissionPct }).from(users).where(and(eq(users.role, "trainer"), eq(users.active, true))),
  ]);
  const canSee = (tid: string | null) => !isTrainer || tid === user.id;
  const myTotal = commission.reduce((s, c) => s + Number(c.total), 0);
  return (
    <div>
      <PageHeader
        title="Personal training"
        description={isTrainer ? "Your PT clients, sessions and commission" : "PT packages, sessions and trainer commissions"}
        actions={
          can(user.role, "pt.sell") && (
            <Button asChild>
              <Link href="/billing/new">
                <Plus /> Sell PT package
              </Link>
            </Button>
          )
        }
      />
      {!isTrainer && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          <Link href="/pt" className={`rounded-full border px-3 py-1 text-xs font-medium ${!trainerId ? "border-zinc-900 bg-zinc-900 text-white" : "bg-white"}`}>
            All trainers
          </Link>
          {trainers.map((t) => (
            <Link key={t.id} href={`/pt?trainer=${t.id}`} className={`rounded-full border px-3 py-1 text-xs font-medium ${trainerId === t.id ? "border-zinc-900 bg-zinc-900 text-white" : "bg-white"}`}>
              {t.name} · {t.pct}%
            </Link>
          ))}
        </div>
      )}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active packages" value={packages.length} />
        <StatCard label="Sessions this week" value={upcoming.filter((u) => istDate(u.s.scheduledAt) >= today).length} sub="scheduled" />
        <StatCard label="Completed this month" value={commission.reduce((s, c) => s + Number(c.sessions), 0)} />
        {(can(user.role, "reports.view") || isTrainer) && <StatCard label={isTrainer ? "My commission (month)" : "Commission (month)"} value={formatINR(myTotal)} tone="good" testId="commission-total" />}
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Section title="Upcoming sessions (next 7 days)">
          {upcoming.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing scheduled.</p>
          ) : (
            <ul className="divide-y" data-testid="pt-upcoming">
              {upcoming.map(({ s, name, trainer }) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <span className="tabular font-medium">
                      {fmtDate(istDate(s.scheduledAt)).replace(/ \d{4}$/, "")} {istTime(s.scheduledAt)}
                    </span>{" "}
                    · <Link href={`/members/${s.memberId}`} className="hover:underline">{name}</Link>
                    {!isTrainer && <span className="text-muted-foreground"> · {trainer}</span>}
                  </span>
                  {canSee(s.trainerId) && can(user.role, "pt.sessions") && (
                    <span className="flex gap-1.5">
                      <InlineAction action={completePtAction} fields={{ sessionId: s.id, status: "completed" }} label="Done" variant="default" />
                      <InlineAction action={completePtAction} fields={{ sessionId: s.id, status: "no_show" }} label="No-show" />
                      <InlineAction action={cancelPtAction} fields={{ sessionId: s.id }} label="Cancel" variant="ghost" />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>
        {!isTrainer && commission.length > 0 && (
          <Section title="Commission this month" description="Package price ÷ sessions × trainer %, accrued per completed session">
            <table className="w-full text-sm">
              <tbody className="tabular divide-y">
                {commission.map((c) => (
                  <tr key={c.trainerId}>
                    <td className="py-1.5">{c.name}</td>
                    <td className="text-right text-muted-foreground">{c.sessions} sessions</td>
                    <td className="text-right font-medium">{formatINR(Number(c.total))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}
      </div>
      <Section title="Active PT packages" className="mt-6">
        {packages.length === 0 ? (
          <EmptyState title="No active PT packages" />
        ) : (
          <ul className="divide-y" data-testid="pt-packages">
            {packages.map(({ m, name, code, trainer }) => {
              const left = m.sessionsTotal - m.sessionsUsed;
              return (
                <li key={m.id} className="flex flex-col gap-3 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <Link href={`/members/${m.memberId}`} className="font-medium hover:underline">
                      {name}
                    </Link>{" "}
                    <span className="text-xs text-muted-foreground">{code}</span>
                    <p className="text-xs text-muted-foreground">
                      {m.planName} · {trainer ?? "—"} · ends {fmtDate(m.endDate)} · {formatINR(sessionCommission(m.price, m.sessionsTotal, m.commissionPct))}/session commission
                    </p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-1.5 w-40 rounded-full bg-zinc-100">
                        <div className="h-1.5 rounded-full bg-[var(--brand)]" style={{ width: `${Math.min(100, (m.sessionsUsed / Math.max(1, m.sessionsTotal)) * 100)}%` }} />
                      </div>
                      <span className="tabular text-xs">
                        {m.sessionsUsed}/{m.sessionsTotal} used · <b>{left} left</b>
                      </span>
                      {left <= 3 && left > 0 && <StatusBadge status="expiring" label="almost done" />}
                    </div>
                  </div>
                  {canSee(m.trainerId) && can(user.role, "pt.sessions") && left > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <ActionForm action={schedulePtAction} className="flex items-center gap-1.5" toastOnSuccess>
                        <input type="hidden" name="membershipId" value={m.id} />
                        <Input type="datetime-local" name="at" className="h-8 w-48" aria-label="Session date and time" required />
                        <SubmitButton variant="outline" size="sm">
                          Schedule
                        </SubmitButton>
                      </ActionForm>
                      <InlineAction action={completePtAction} fields={{ membershipId: m.id, status: "completed" }} label="Log session now" variant="default" />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}
