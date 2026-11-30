import type { Metadata } from "next";
import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, dayCloses, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { fmtDate, fmtDateTime, todayIST } from "@/lib/time";
import { ActionForm, Field, InlineAction, SubmitButton, TextField } from "@/components/form";
import { Money, PageHeader, Section, StatusBadge } from "@/components/kit";
import { closeDayAction, reopenDayAction } from "@/actions/billing";
import { daySummary } from "@/server/billing";

export const metadata: Metadata = { title: "Day close" };

export default async function DayClosePage({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const user = await requirePage("billing.dayclose");
  const db = await getDb();
  const sp = await searchParams;
  const all = await db.select().from(branches).where(eq(branches.active, true)).orderBy(asc(branches.name));
  const scoped = await activeBranch(user);
  const branchId = user.branchId ?? (sp.branch && all.some((b) => b.id === sp.branch) ? sp.branch : scoped ?? all[0]?.id);
  const branch = all.find((b) => b.id === branchId);
  if (!branch) return <p>No branch configured.</p>;
  const today = todayIST();
  const [s, [closed], history] = await Promise.all([
    daySummary(db, branch.id, today),
    db.select().from(dayCloses).where(and(eq(dayCloses.branchId, branch.id), eq(dayCloses.date, today))).limit(1),
    db.select({ c: dayCloses, by: users.name }).from(dayCloses).leftJoin(users, eq(users.id, dayCloses.closedBy)).where(eq(dayCloses.branchId, branch.id)).orderBy(desc(dayCloses.date)).limit(14),
  ]);
  const isClosed = closed && !closed.reopenedAt;
  return (
    <div className="max-w-4xl">
      <PageHeader title="Day close" description={`${branch.name} · ${fmtDate(today)}`} back={{ href: "/billing", label: "Billing" }} />
      {!user.branchId && all.length > 1 && (
        <form className="mb-4 flex items-center gap-2 text-sm">
          <label htmlFor="b">Branch</label>
          <select id="b" name="branch" defaultValue={branch.id} className="h-8 rounded-lg border bg-white px-2">
            {all.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button className="rounded-lg border px-2.5 py-1">Show</button>
        </form>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <Section title="Today's collections" description={`${s.count} transaction(s)`}>
          <dl className="tabular space-y-1.5 text-sm">
            {Object.entries(s.totals).map(([k, v]) => (
              <div key={k} className="flex justify-between">
                <dt className="text-muted-foreground uppercase">{k}</dt>
                <dd>{formatINR(v)}</dd>
              </div>
            ))}
            {s.refunds > 0 && (
              <div className="flex justify-between text-red-700">
                <dt>Refunds (included above)</dt>
                <dd>−{formatINR(s.refunds)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t pt-2 font-semibold">
              <dt>Net total</dt>
              <dd data-testid="day-net">{formatINR(s.net)}</dd>
            </div>
          </dl>
        </Section>
        <Section title={isClosed ? "Closed" : "Count the cash drawer"}>
          {isClosed ? (
            <div className="space-y-2 text-sm" data-testid="day-closed">
              <p>
                Expected cash <Money paise={closed.expectedCash} />, counted <Money paise={closed.countedCash} /> —{" "}
                {closed.variance === 0 ? <StatusBadge status="ok" label="matches" /> : <StatusBadge status="expired" label={`variance ${formatINR(closed.variance)}`} />}
              </p>
              {closed.note && <p className="text-muted-foreground">Note: {closed.note}</p>}
              <p className="text-xs text-muted-foreground">New payments for today are locked for this branch.</p>
              {can(user.role, "billing.reopen") && <InlineAction action={reopenDayAction} fields={{ branchId: branch.id }} label="Reopen day" confirm="Reopen today? Payments can be recorded again and the day must be closed again." />}
            </div>
          ) : (
            <ActionForm action={closeDayAction} className="grid gap-3">
              <input type="hidden" name="branchId" value={branch.id} />
              <p className="text-sm">
                Expected cash in drawer: <b className="tabular">{formatINR(s.expectedCash)}</b>
              </p>
              <Field label="Cash counted ₹" name="counted" inputMode="decimal" required />
              <TextField label="Note (required if it does not match)" name="note" rows={2} />
              <SubmitButton>Close the day</SubmitButton>
            </ActionForm>
          )}
        </Section>
      </div>
      <Section title="Recent closes" className="mt-6">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1">Date</th>
              <th className="text-right">Expected</th>
              <th className="text-right">Counted</th>
              <th className="text-right">Variance</th>
              <th className="hidden pl-4 sm:table-cell">Closed by</th>
            </tr>
          </thead>
          <tbody className="tabular divide-y">
            {history.map(({ c, by }) => (
              <tr key={c.id}>
                <td className="py-1.5">{fmtDate(c.date)}</td>
                <td className="text-right">{formatINR(c.expectedCash)}</td>
                <td className="text-right">{formatINR(c.countedCash)}</td>
                <td className={`text-right ${c.variance ? "text-red-700" : ""}`}>{formatINR(c.variance)}</td>
                <td className="hidden pl-4 text-xs text-muted-foreground sm:table-cell">
                  {by} · {fmtDateTime(c.createdAt)}
                  {c.reopenedAt ? " · reopened" : ""}
                </td>
              </tr>
            ))}
            {history.length === 0 && (
              <tr>
                <td colSpan={5} className="py-3 text-center text-muted-foreground">
                  No closes yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Section>
    </div>
  );
}
