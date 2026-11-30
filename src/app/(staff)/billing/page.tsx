import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import { Lock, Plus, ReceiptIndianRupee } from "lucide-react";
import { getDb } from "@/db";
import { invoices, members } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { addDays, fmtDate, todayIST } from "@/lib/time";
import { EmptyState, Money, PageHeader, StatCard, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const metadata: Metadata = { title: "Billing" };

const FILTERS = [
  ["", "All"],
  ["due", "Dues"],
  ["paid", "Paid"],
  ["cancelled", "Cancelled / refunded"],
] as const;

export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePage("billing.view");
  const sp = await searchParams;
  const db = await getDb();
  const branchId = await activeBranch(user);
  const today = todayIST();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : sp.status === "due" ? "2000-01-01" : addDays(today, -30);
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today;
  const q = (sp.q ?? "").trim().slice(0, 60);
  const statusCond =
    sp.status === "due" ? inArray(invoices.status, ["unpaid", "partial"]) : sp.status === "paid" ? eq(invoices.status, "paid") : sp.status === "cancelled" ? inArray(invoices.status, ["cancelled", "refunded"]) : undefined;
  const where = and(gte(invoices.date, from), lte(invoices.date, to), branchId ? eq(invoices.branchId, branchId) : undefined, statusCond, q ? or(ilike(invoices.number, `%${q}%`), ilike(members.name, `%${q}%`), ilike(members.phone, `%${q}%`)) : undefined);
  const [rows, [sum]] = await Promise.all([
    db
      .select({ id: invoices.id, number: invoices.number, date: invoices.date, total: invoices.total, paid: invoices.paid, refunded: invoices.refunded, status: invoices.status, name: members.name, memberId: members.id })
      .from(invoices)
      .innerJoin(members, eq(members.id, invoices.memberId))
      .where(where)
      .orderBy(desc(invoices.createdAt))
      .limit(200),
    db
      .select({
        billed: sql<number>`coalesce(sum(${invoices.total}) filter (where ${invoices.status} <> 'cancelled'),0)`,
        collected: sql<number>`coalesce(sum(${invoices.paid} - ${invoices.refunded}),0)`,
        due: sql<number>`coalesce(sum(${invoices.total} - ${invoices.paid}) filter (where ${invoices.status} in ('unpaid','partial')),0)`,
      })
      .from(invoices)
      .innerJoin(members, eq(members.id, invoices.memberId))
      .where(where),
  ]);
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) p.set(k, v);
    return `?${p.toString()}`;
  };
  return (
    <div>
      <PageHeader
        title="Billing"
        description={`Invoices ${fmtDate(from === "2000-01-01" ? rows[rows.length - 1]?.date ?? today : from)} – ${fmtDate(to)}`}
        actions={
          <>
            {can(user.role, "billing.dayclose") && (
              <Button asChild variant="outline">
                <Link href="/billing/day-close">
                  <Lock /> Day close
                </Link>
              </Button>
            )}
            {can(user.role, "billing.create") && (
              <Button asChild>
                <Link href="/billing/new">
                  <Plus /> New sale
                </Link>
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-3 gap-3">
        <StatCard label="Billed" value={formatINR(Number(sum.billed))} />
        <StatCard label="Collected (net)" value={formatINR(Number(sum.collected))} tone="good" />
        <StatCard label="Outstanding" value={formatINR(Number(sum.due))} tone={Number(sum.due) > 0 ? "bad" : "default"} />
      </div>
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex gap-1.5 overflow-x-auto">
          {FILTERS.map(([k, label]) => (
            <Link key={k} href={qs({ status: k || undefined })} className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${(sp.status ?? "") === k ? "border-zinc-900 bg-zinc-900 text-white" : "bg-white hover:bg-zinc-50"}`}>
              {label}
            </Link>
          ))}
        </div>
        <form className="flex flex-wrap items-center gap-2">
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
          <Input name="q" defaultValue={q} placeholder="Invoice no., name or mobile" className="h-8 w-56" aria-label="Search invoices" />
          <Input type="date" name="from" defaultValue={sp.from ?? (sp.status === "due" ? "" : from)} className="h-8 w-36" aria-label="From date" />
          <Input type="date" name="to" defaultValue={to} className="h-8 w-36" aria-label="To date" />
          <Button type="submit" variant="outline" size="sm">
            Filter
          </Button>
        </form>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={ReceiptIndianRupee} title="No invoices in this range" />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full text-sm" data-testid="invoices-table">
            <thead className="border-b bg-zinc-50/80 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Invoice</th>
                <th className="px-4 py-2.5 font-medium">Member</th>
                <th className="px-4 py-2.5 text-right font-medium">Total</th>
                <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Balance</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-zinc-50/60">
                  <td className="px-4 py-2.5">
                    <Link href={`/billing/${r.id}`} className="font-medium hover:underline">
                      {r.number}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{fmtDate(r.date)}</span>
                  </td>
                  <td className="px-4 py-2.5">
                    <Link href={`/members/${r.memberId}?tab=billing`} className="hover:underline">
                      {r.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money paise={r.total} />
                  </td>
                  <td className="hidden px-4 py-2.5 text-right sm:table-cell">{r.status === "unpaid" || r.status === "partial" ? <span className="tabular font-medium text-red-700">{formatINR(r.total - r.paid)}</span> : "—"}</td>
                  <td className="px-4 py-2.5">
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
