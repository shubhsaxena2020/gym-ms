/** Money is integer paise everywhere. */
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const inr0 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export function formatINR(paise: number, opts: { decimals?: boolean } = {}): string {
  const rupees = paise / 100;
  if (opts.decimals === false || Number.isInteger(rupees)) return inr0.format(Math.round(rupees));
  return inr.format(rupees);
}

/** Compact for charts/KPIs: ₹1.2L, ₹3.4K, ₹1.1Cr. */
export function formatINRCompact(paise: number): string {
  const r = paise / 100;
  const abs = Math.abs(r);
  if (abs >= 1e7) return `₹${(r / 1e7).toFixed(abs >= 1e8 ? 0 : 1)}Cr`;
  if (abs >= 1e5) return `₹${(r / 1e5).toFixed(abs >= 1e6 ? 0 : 1)}L`;
  if (abs >= 1e3) return `₹${(r / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}K`;
  return `₹${Math.round(r)}`;
}

/** Parse a rupee string like "1,500.50" into paise; null if invalid. */
export function parseRupees(input: string | null | undefined): number | null {
  if (input == null) return null;
  const s = String(input).replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export type TaxLine = { taxable: number; tax: number; cgst: number; sgst: number; total: number };

/**
 * GST for one line, in paise. `amount` is the line amount after discount.
 * Inclusive: amount already contains tax. Exclusive: tax is added on top.
 * Intra-state split: CGST = round(tax / 2), SGST = tax - CGST (so the halves always sum exactly).
 */
export function gstLine(amount: number, rateBp: number, inclusive: boolean): TaxLine {
  if (amount < 0) throw new Error("negative amount");
  if (rateBp <= 0) return { taxable: amount, tax: 0, cgst: 0, sgst: 0, total: amount };
  let taxable: number;
  let total: number;
  if (inclusive) {
    total = amount;
    taxable = Math.round((amount * 10000) / (10000 + rateBp));
  } else {
    taxable = amount;
    total = amount + Math.round((amount * rateBp) / 10000);
  }
  const tax = total - taxable;
  const cgst = Math.round(tax / 2);
  return { taxable, tax, cgst, sgst: tax - cgst, total };
}

export const pct = (bp: number) => `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 2)}%`;
