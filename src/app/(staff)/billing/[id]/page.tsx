import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, invoiceItems, invoices, members, payments } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { InvoiceDocument } from "@/components/invoice-doc";
import { PageHeader, StatusBadge } from "@/components/kit";
import { InvoiceActions, PrintButton } from "@/components/invoice-actions";
import { WaButton } from "@/components/wa";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const user = await requirePage("billing.view");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [[inv], items, pays, cfg] = await Promise.all([
    db.select().from(invoices).where(eq(invoices.id, id)).limit(1),
    db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, id)),
    db.select().from(payments).where(eq(payments.invoiceId, id)).orderBy(asc(payments.createdAt)),
    getSettings(db, ["gym", "billing"]),
  ]);
  if (!inv) notFound();
  const [[m], [br]] = await Promise.all([
    db.select().from(members).where(eq(members.id, inv.memberId)).limit(1),
    inv.branchId ? db.select().from(branches).where(eq(branches.id, inv.branchId)).limit(1) : Promise.resolve([undefined]),
  ]);
  const due = inv.total - inv.paid;
  const open = inv.status !== "cancelled" && inv.status !== "refunded";
  return (
    <div>
      <div className="no-print">
        <PageHeader
          title={inv.number}
          description={<StatusBadge status={inv.status} />}
          back={{ href: `/members/${inv.memberId}?tab=billing`, label: m.name }}
          actions={
            <>
              {due > 0 && open && can(user.role, "messages.send") && <WaButton member={inv.memberId} template="paymentDue" label="Send reminder" />}
              <PrintButton />
            </>
          }
        />
        {sp.new && <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">Invoice created{inv.paid > 0 ? " and payment recorded" : ""}.</p>}
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <InvoiceDocument inv={inv} items={items} pays={pays} member={m} gym={cfg.gym} billing={cfg.billing} branch={br ?? null} />
        <div className="no-print">
          <InvoiceActions invoiceId={inv.id} due={open ? due : 0} refundable={inv.status === "cancelled" ? 0 : inv.paid - inv.refunded} canPay={can(user.role, "billing.create") && open && due > 0} canRefund={can(user.role, "billing.refund")} canVoid={can(user.role, "billing.void") && inv.status !== "cancelled" && inv.paid - inv.refunded === 0} />
        </div>
      </div>
    </div>
  );
}
