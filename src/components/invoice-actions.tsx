"use client";

import * as React from "react";
import { Printer } from "lucide-react";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/form";
import { Button } from "@/components/ui/button";
import { paymentAction, refundAction, voidAction } from "@/actions/billing";
import { formatINR } from "@/lib/money";

const MODES = [
  { value: "upi", label: "UPI" },
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "bank", label: "Bank transfer" },
  { value: "cheque", label: "Cheque" },
];

export function PrintButton() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      <Printer /> Print / PDF
    </Button>
  );
}

export function InvoiceActions({ invoiceId, due, refundable, canPay, canRefund, canVoid }: { invoiceId: string; due: number; refundable: number; canPay: boolean; canRefund: boolean; canVoid: boolean }) {
  return (
    <div className="space-y-4">
      {canPay && (
        <section className="rounded-xl border bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold">Record payment</h2>
          <ActionForm action={paymentAction} resetOnSuccess className="grid gap-3">
            <input type="hidden" name="invoiceId" value={invoiceId} />
            <Field label={`Amount ₹ (due ${formatINR(due)})`} name="amount" defaultValue={(due / 100).toFixed(due % 100 ? 2 : 0)} inputMode="decimal" required />
            <SelectField label="Mode" name="mode" options={MODES} />
            <Field label="UPI / reference (optional)" name="reference" />
            <SubmitButton>Record payment</SubmitButton>
          </ActionForm>
        </section>
      )}
      {canRefund && refundable > 0 && (
        <section className="rounded-xl border bg-white p-4">
          <h2 className="mb-1 text-sm font-semibold">Refund</h2>
          <p className="mb-3 text-xs text-muted-foreground">Up to {formatINR(refundable)} can be refunded.</p>
          <ActionForm action={refundAction} className="grid gap-3">
            <input type="hidden" name="invoiceId" value={invoiceId} />
            <Field label="Refund amount ₹" name="amount" inputMode="decimal" required />
            <SelectField label="Paid back by" name="mode" options={MODES} />
            <Field label="Reason" name="reason" required />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="cancelMemberships" value="1" defaultChecked /> Cancel the membership(s) on a full refund
            </label>
            <SubmitButton variant="destructive">Record refund</SubmitButton>
          </ActionForm>
        </section>
      )}
      {canVoid && (
        <section className="rounded-xl border bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold">Cancel invoice</h2>
          <ActionForm action={voidAction} className="grid gap-3">
            <input type="hidden" name="invoiceId" value={invoiceId} />
            <Field label="Reason" name="reason" required />
            <SubmitButton variant="destructive">Cancel invoice</SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
