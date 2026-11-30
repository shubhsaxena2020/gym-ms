import { UserError } from "./errors";
import { gstLine } from "./money";

export type LineInput = {
  kind: "membership" | "pt" | "addon" | "class_pack" | "registration" | "product" | "fee" | "other";
  refId?: string | null;
  description: string;
  sac?: string;
  qty: number;
  unitPrice: number; // paise
  discount: number; // paise, for the whole line
  taxRateBp: number;
};

export type ComputedLine = LineInput & { taxable: number; tax: number; cgst: number; sgst: number; total: number };

/** Computes every line and the invoice totals. Unregistered gyms charge no GST (bill of supply). */
export function computeInvoice(lines: LineInput[], opts: { inclusive: boolean; gstRegistered: boolean }) {
  const out: ComputedLine[] = [];
  let subtotal = 0, discount = 0, taxable = 0, cgst = 0, sgst = 0, total = 0;
  for (const l of lines) {
    if (!Number.isInteger(l.qty) || l.qty < 1) throw new UserError("Quantity must be at least 1.");
    if (!Number.isInteger(l.unitPrice) || l.unitPrice < 0) throw new UserError("Price cannot be negative.");
    const gross = l.unitPrice * l.qty;
    if (!Number.isInteger(l.discount) || l.discount < 0 || l.discount > gross) throw new UserError("A discount cannot be more than the line amount.");
    const rate = opts.gstRegistered ? l.taxRateBp : 0;
    const t = gstLine(gross - l.discount, rate, opts.inclusive);
    out.push({ ...l, taxRateBp: rate, ...t });
    subtotal += gross;
    discount += l.discount;
    taxable += t.taxable;
    cgst += t.cgst;
    sgst += t.sgst;
    total += t.total;
  }
  return { lines: out, subtotal, discount, taxable, cgst, sgst, total };
}

