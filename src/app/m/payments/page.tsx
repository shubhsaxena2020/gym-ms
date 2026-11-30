import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { invoices } from "@/db/schema";
import { requireMember } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { fmtDate } from "@/lib/time";
import { StatusBadge } from "@/components/kit";

export const metadata: Metadata = { title: "Payments" };

export default async function MemberPayments() {
  const u = await requireMember("/m/payments");
  const db = await getDb();
  const rows = await db.select().from(invoices).where(eq(invoices.memberId, u.memberId)).orderBy(desc(invoices.createdAt)).limit(50);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Payments & receipts</h1>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">No invoices yet.</p>}
      <ul className="space-y-2" data-testid="member-invoices">
        {rows.map((i) => (
          <li key={i.id}>
            <Link href={`/m/payments/${i.id}`} className="flex items-center justify-between rounded-2xl border bg-white p-4">
              <span>
                <span className="block text-sm font-semibold">{i.number}</span>
                <span className="block text-xs text-muted-foreground">{fmtDate(i.date)}</span>
              </span>
              <span className="text-right">
                <span className="block text-sm font-semibold tabular-nums">{formatINR(i.total)}</span>
                <StatusBadge status={i.status} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
