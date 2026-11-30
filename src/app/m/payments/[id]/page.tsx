import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, invoiceItems, invoices, members, payments } from "@/db/schema";
import { requireMember } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { InvoiceDocument } from "@/components/invoice-doc";
import { PrintButton } from "@/components/invoice-actions";

export const metadata: Metadata = { title: "Receipt" };

export default async function MemberInvoice({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireMember("/m/payments");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  // Scoped to the signed-in member: another member's invoice id returns 404.
  const [[inv], items, pays, cfg, [m]] = await Promise.all([
    db.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.memberId, u.memberId))).limit(1),
    db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, id)),
    db.select().from(payments).where(and(eq(payments.invoiceId, id), eq(payments.memberId, u.memberId))).orderBy(asc(payments.createdAt)),
    getSettings(db, ["gym", "billing"]),
    db.select().from(members).where(eq(members.id, u.memberId)).limit(1),
  ]);
  if (!inv) notFound();
  const [br] = inv.branchId ? await db.select().from(branches).where(eq(branches.id, inv.branchId)).limit(1) : [undefined];
  return (
    <div className="space-y-3">
      <div className="no-print flex items-center justify-between">
        <Link href="/m/payments" className="text-sm underline">
          ← Payments
        </Link>
        <PrintButton />
      </div>
      <InvoiceDocument inv={inv} items={items} pays={pays} member={m} gym={cfg.gym} billing={cfg.billing} branch={br ?? null} />
    </div>
  );
}
