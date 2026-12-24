import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { formatINR, formatINRCompact } from "@/lib/money";
import { addDays, fmtDate, todayIST } from "@/lib/time";
import { titleCase } from "@/lib/utils-format";
import { BarChart, Heatmap } from "@/components/charts";
import { Money, PageHeader, Section, StatCard, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { attendanceHeatmap, churnList, renewalsDue, reportData } from "@/server/stats";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await requirePage("reports.view");
  const sp = await searchParams;
  const today = todayIST();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : addDays(today, -179);
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today;
  const db = await getDb();
  const branchId = await activeBranch(user);
  const [r, churn, heat, renewals] = await Promise.all([reportData(db, branchId, from, to), churnList(db, branchId, today), attendanceHeatmap(db, branchId, 8, today), renewalsDue(db, branchId, addDays(today, -30), addDays(today, 30))]);
  const funnelOrder = ["new", "contacted", "trial", "negotiation", "won", "lost"];
  const leadsTotal = funnelOrder.reduce((s, k) => s + (r.funnel[k] ?? 0), 0);
  const csv = (kind: string) => `/api/reports/csv?kind=${kind}&from=${from}&to=${to}`;
  const expired = renewals.filter((x) => x.endDate < today);
  return (
    <div>
      <PageHeader
        title="Reports"
        description={`${fmtDate(from)} – ${fmtDate(to)}`}
        actions={
          <form className="flex flex-wrap items-center gap-2">
            <Input type="date" name="from" defaultValue={from} className="h-8 w-36" aria-label="From" />
            <Input type="date" name="to" defaultValue={to} className="h-8 w-36" aria-label="To" />
            <Button type="submit" variant="outline" size="sm">
              Apply
            </Button>
          </form>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Collected (net)" value={formatINR(r.collected)} tone="good" />
        <StatCard label="Expenses" value={formatINR(r.expenseTotal)} />
        <StatCard label="Profit" value={formatINR(r.profit)} tone={r.profit >= 0 ? "good" : "bad"} />
        <StatCard label="GST collected" value={formatINR(r.gst.reduce((s, g) => s + g.cgst + g.sgst, 0))} sub="CGST + SGST on invoices" />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Section title="Revenue by month" actions={<CsvLink href={csv("payments")} />}>
          <BarChart ariaLabel="Net collections by month" data={r.byMonth.map((m) => ({ label: m.month, value: m.collected - m.refunds }))} format={(v) => formatINR(v)} />
          <table className="mt-4 w-full text-sm">
            <tbody className="tabular divide-y">
              {r.byMonth.map((m) => (
                <tr key={m.month}>
                  <td className="py-1">{m.month}</td>
                  <td className="text-right">{formatINR(m.collected)}</td>
                  <td className="text-right text-red-700">{m.refunds ? `−${formatINR(m.refunds)}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title="Collections by mode & sales by type">
          <div className="grid gap-6 sm:grid-cols-2">
            <ul className="tabular space-y-1.5 text-sm">
              {r.byMode.map((m) => (
                <li key={m.mode} className="flex justify-between">
                  <span className="uppercase">{m.mode}</span>
                  <Money paise={m.total} />
                </li>
              ))}
            </ul>
            <ul className="tabular space-y-1.5 text-sm">
              {r.byKind.map((k) => (
                <li key={k.kind} className="flex justify-between">
                  <span>{titleCase(k.kind)}</span>
                  <span>
                    {formatINRCompact(k.total)} <span className="text-xs text-muted-foreground">({k.count})</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <h3 className="mt-5 mb-2 text-xs font-semibold text-muted-foreground uppercase">Plans sold</h3>
          <ul className="tabular space-y-1 text-sm">
            {r.plansSold.map((p) => (
              <li key={p.plan} className="flex justify-between">
                <span>{p.plan}</span>
                <span>
                  {p.count} · {formatINRCompact(p.revenue)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="GST summary (output tax)" description="For your CA / GSTR-1. Confirm rates with your CA." actions={<CsvLink href={csv("gst")} />}>
          <div className="overflow-x-auto" role="region" aria-label="GST summary table" tabIndex={0}>
          <table className="w-full text-sm" data-testid="gst-table">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1">Month</th>
                <th className="text-right">Invoices</th>
                <th className="text-right">Taxable</th>
                <th className="text-right">CGST</th>
                <th className="text-right">SGST</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody className="tabular divide-y">
              {r.gst.map((g) => (
                <tr key={g.month}>
                  <td className="py-1">{g.month}</td>
                  <td className="text-right">{g.count}</td>
                  <td className="text-right">{formatINR(g.taxable)}</td>
                  <td className="text-right">{formatINR(g.cgst)}</td>
                  <td className="text-right">{formatINR(g.sgst)}</td>
                  <td className="text-right">{formatINR(g.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Section>
        <Section title="Expenses & P&L" actions={<CsvLink href={csv("expenses")} />}>
          <ul className="tabular space-y-1.5 text-sm">
            {r.expenses.map((e) => (
              <li key={e.category} className="flex items-center gap-3">
                <span className="w-36 shrink-0">{e.category}</span>
                <span className="h-2 flex-1 rounded-full bg-zinc-100">
                  <span className="block h-2 rounded-full bg-[var(--brand-2)]" style={{ width: `${(e.total / Math.max(1, r.expenses[0]?.total ?? 1)) * 100}%` }} />
                </span>
                <span className="w-24 text-right">{formatINRCompact(e.total)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 border-t pt-3 text-sm">
            Collected {formatINR(r.collected)} − expenses {formatINR(r.expenseTotal)} = <b className={r.profit >= 0 ? "text-emerald-700" : "text-red-700"}>{formatINR(r.profit)}</b>
          </p>
        </Section>
        <Section title="Lead funnel & sources">
          <div className="space-y-1.5">
            {funnelOrder.map((k) => (
              <div key={k} className="flex items-center gap-3 text-sm">
                <span className="w-24 capitalize">{k}</span>
                <span className="h-3 flex-1 rounded bg-zinc-100">
                  <span className="block h-3 rounded bg-[var(--brand)]" style={{ width: `${((r.funnel[k] ?? 0) / Math.max(1, leadsTotal)) * 100}%` }} />
                </span>
                <span className="tabular w-8 text-right">{r.funnel[k] ?? 0}</span>
              </div>
            ))}
          </div>
          <table className="mt-4 w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1">Source</th>
                <th className="text-right">Leads</th>
                <th className="text-right">Won</th>
                <th className="text-right">Rate</th>
              </tr>
            </thead>
            <tbody className="tabular divide-y">
              {r.sources.map((s) => (
                <tr key={s.source}>
                  <td className="py-1">{titleCase(s.source)}</td>
                  <td className="text-right">{s.count}</td>
                  <td className="text-right">{s.won}</td>
                  <td className="text-right">{Math.round((s.won / Math.max(1, s.count)) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title="Trainer commissions" description="Accrued per completed PT session" actions={<CsvLink href={csv("commissions")} />}>
          {r.commissions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No completed PT sessions in this range.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody className="tabular divide-y">
                {r.commissions.map((c) => (
                  <tr key={c.trainerId}>
                    <td className="py-1.5">{c.name}</td>
                    <td className="text-right text-muted-foreground">{c.sessions} sessions</td>
                    <td className="text-right font-medium">{formatINR(c.commission)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
        <Section title="Top referrers" description="Members who brought new members in this range" actions={<CsvLink href={csv("members")} />}>
          {r.referrers.length === 0 ? (
            <p className="text-sm text-muted-foreground">No referrals recorded in this range.</p>
          ) : (
            <ul className="divide-y text-sm" data-testid="referrers">
              {r.referrers.map((x) => (
                <li key={x.id} className="flex justify-between py-1.5">
                  <Link href={`/members/${x.id}`} className="hover:underline">
                    {x.name}
                  </Link>
                  <span className="tabular">{x.count}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Member list CSV (all members with plan and status) is the CSV link above.</p>
        </Section>
        <Section title="Busy hours" description="Average check-ins, last 8 weeks">
          <Heatmap grid={heat} />
        </Section>
        <Section title={`Churn risk (${churn.filter((c) => c.risk.level !== "low").length} at risk)`} className="xl:col-span-2" actions={<CsvLink href={csv("churn")} />}>
          <div id="churn" className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="churn-table">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1.5">Member</th>
                  <th>Risk</th>
                  <th className="hidden md:table-cell">Why</th>
                  <th className="hidden lg:table-cell">Suggested action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {churn
                  .filter((c) => c.risk.level !== "low")
                  .slice(0, 60)
                  .map((c) => (
                    <tr key={c.memberId}>
                      <td className="py-2">
                        <Link href={`/members/${c.memberId}`} className="font-medium hover:underline">
                          {c.name}
                        </Link>
                        <span className="block text-xs text-muted-foreground">{c.code}</span>
                      </td>
                      <td>
                        <StatusBadge status={c.risk.level} label={`${c.risk.score}`} />
                      </td>
                      <td className="hidden text-xs text-muted-foreground md:table-cell">{c.risk.reasons.join(" · ")}</td>
                      <td className="hidden text-xs lg:table-cell">{c.risk.action}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Section>
        <Section title={`Expired in the last 30 days, not renewed (${expired.length})`} className="xl:col-span-2">
          <ul className="grid gap-x-6 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {expired.map((x) => (
              <li key={x.memberId} className="flex justify-between border-b py-1.5">
                <Link href={`/members/${x.memberId}`} className="hover:underline">
                  {x.name}
                </Link>
                <span className="text-xs text-muted-foreground">
                  {x.planName} · {fmtDate(x.endDate)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}

function CsvLink({ href }: { href: string }) {
  return (
    <a href={href} className="inline-flex items-center gap-1 text-xs font-medium underline">
      <Download className="size-3.5" /> CSV
    </a>
  );
}
