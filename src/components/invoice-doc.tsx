import type { invoiceItems, invoices, payments } from "@/db/schema";
import { formatINR, pct } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { fmtDate } from "@/lib/time";
import { UpiPay } from "./upi-pay";

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function two(n: number) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`;
}
function three(n: number) {
  return `${n >= 100 ? ONES[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " : "") : ""}${n % 100 ? two(n % 100) : ""}`;
}
/** Indian numbering (lakh/crore) amount in words, e.g. 12999.50 -> "Twelve Thousand Nine Hundred Ninety Nine Rupees and Fifty Paise". */
export function rupeesInWords(paise: number): string {
  const r = Math.floor(paise / 100), p = paise % 100;
  if (r === 0 && p === 0) return "Zero Rupees";
  const parts: string[] = [];
  const crore = Math.floor(r / 1e7), lakh = Math.floor((r % 1e7) / 1e5), thousand = Math.floor((r % 1e5) / 1e3), rest = r % 1e3;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (rest) parts.push(three(rest));
  return `${parts.join(" ")}${r ? " Rupees" : ""}${p ? `${r ? " and " : ""}${two(p)} Paise` : ""} Only`;
}

type Inv = typeof invoices.$inferSelect;
type Item = typeof invoiceItems.$inferSelect;
type Pay = typeof payments.$inferSelect;

export function InvoiceDocument({ inv, items, pays, member, gym, billing, branch }: { inv: Inv; items: Item[]; pays: Pay[]; member: { name: string; code: string; phone: string; address: string }; gym: { name: string; address: string; phone: string; email: string }; billing: { legalName: string; gstRegistered: boolean; stateCode: string; invoiceFooter: string; upiId: string }; branch: { name: string; address: string; phone: string } | null }) {
  const taxInvoice = Boolean(inv.gstin);
  const rates = [...new Set(items.map((i) => i.taxRateBp))].filter((r) => r > 0);
  return (
    <article className="mx-auto max-w-3xl rounded-xl border bg-white p-6 text-sm print:max-w-none print:rounded-none print:border-0 print:p-0" data-testid="invoice-doc">
      <header className="flex flex-col justify-between gap-4 border-b pb-4 sm:flex-row">
        <div>
          <p className="text-lg font-semibold">{billing.legalName || gym.name}</p>
          <p className="text-muted-foreground">{branch?.address || gym.address}</p>
          {(branch?.phone || gym.phone) && <p className="text-muted-foreground">Ph: {formatPhone(branch?.phone || gym.phone)}</p>}
          {taxInvoice && <p className="font-medium">GSTIN: {inv.gstin}</p>}
        </div>
        <div className="sm:text-right">
          <p className="text-base font-semibold tracking-wide uppercase">{taxInvoice ? "Tax invoice" : "Bill of supply"}</p>
          <p>
            No. <b>{inv.number}</b>
          </p>
          <p>Date: {fmtDate(inv.date)}</p>
          {taxInvoice && <p className="text-xs text-muted-foreground">Place of supply: state code {billing.stateCode}</p>}
          {inv.status === "cancelled" && <p className="mt-1 inline-block rounded border border-red-300 px-2 py-0.5 text-xs font-bold text-red-700">CANCELLED</p>}
        </div>
      </header>
      <section className="border-b py-3">
        <p className="text-xs text-muted-foreground uppercase">Billed to</p>
        <p className="font-medium">
          {member.name} <span className="font-normal text-muted-foreground">({member.code})</span>
        </p>
        <p className="text-muted-foreground">
          {formatPhone(member.phone)}
          {member.address ? ` · ${member.address}` : ""}
        </p>
      </section>
      <table className="mt-3 w-full">
        <thead className="border-b text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-1.5">Description</th>
            {taxInvoice && <th className="hidden py-1.5 sm:table-cell">SAC</th>}
            <th className="py-1.5 text-right">Qty</th>
            <th className="py-1.5 text-right">Amount</th>
            {taxInvoice && <th className="hidden py-1.5 text-right sm:table-cell">GST</th>}
          </tr>
        </thead>
        <tbody className="tabular divide-y">
          {items.map((i) => (
            <tr key={i.id}>
              <td className="py-2 pr-2">
                {i.description}
                {i.discount > 0 && <span className="block text-xs text-emerald-700">Discount −{formatINR(i.discount)}</span>}
              </td>
              {taxInvoice && <td className="hidden py-2 sm:table-cell">{i.sac}</td>}
              <td className="py-2 text-right">{i.qty}</td>
              <td className="py-2 text-right">{formatINR(i.unitPrice * i.qty)}</td>
              {taxInvoice && <td className="hidden py-2 text-right sm:table-cell">{pct(i.taxRateBp)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex justify-end">
        <dl className="tabular w-full max-w-xs space-y-1">
          <Row k="Subtotal" v={formatINR(inv.subtotal)} />
          {inv.discount > 0 && <Row k="Discount" v={`−${formatINR(inv.discount)}`} />}
          {taxInvoice && (
            <>
              <Row k="Taxable value" v={formatINR(inv.taxable)} />
              <Row k={`CGST${rates.length === 1 ? ` @ ${pct(rates[0] / 2)}` : ""}`} v={formatINR(inv.cgst)} />
              <Row k={`SGST${rates.length === 1 ? ` @ ${pct(rates[0] / 2)}` : ""}`} v={formatINR(inv.sgst)} />
            </>
          )}
          <div className="flex justify-between border-t pt-1.5 text-base font-semibold">
            <dt>Total</dt>
            <dd>{formatINR(inv.total)}</dd>
          </div>
          <Row k="Paid" v={formatINR(inv.paid)} />
          {inv.refunded > 0 && <Row k="Refunded" v={`−${formatINR(inv.refunded)}`} />}
          {inv.status !== "cancelled" && inv.status !== "refunded" && inv.total - inv.paid > 0 && <Row k="Balance due" v={formatINR(inv.total - inv.paid)} strong />}
        </dl>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Amount in words: {rupeesInWords(inv.total)}</p>
      {taxInvoice && inv.taxInclusive && <p className="text-xs text-muted-foreground">Prices are inclusive of GST.</p>}
      {pays.length > 0 && (
        <section className="mt-4 border-t pt-3">
          <p className="mb-1 text-xs text-muted-foreground uppercase">Receipts</p>
          <ul className="tabular space-y-0.5 text-xs">
            {pays.map((p) => (
              <li key={p.id} className="flex justify-between">
                <span>
                  {p.receiptNo} · {fmtDate(p.date)} · {p.mode.toUpperCase()}
                  {p.reference ? ` (${p.reference})` : ""} {p.kind === "refund" ? "· REFUND" : ""}
                </span>
                <span>
                  {p.kind === "refund" ? "−" : ""}
                  {formatINR(p.amount)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {inv.notes && <p className="mt-3 text-xs whitespace-pre-line text-muted-foreground">{inv.notes}</p>}
      {billing.upiId && inv.total - inv.paid > 0 && inv.status !== "cancelled" && inv.status !== "refunded" && (
        <div className="mt-4 border-t pt-3">
          <UpiPay vpa={billing.upiId} payee={billing.legalName || gym.name} amountPaise={inv.total - inv.paid} note={inv.number} compact />
        </div>
      )}
      <footer className="mt-6 border-t pt-3 text-[11px] text-muted-foreground">{billing.invoiceFooter} · Computer-generated invoice.</footer>
    </article>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "font-semibold text-red-700" : ""}`}>
      <dt className={strong ? "" : "text-muted-foreground"}>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}
