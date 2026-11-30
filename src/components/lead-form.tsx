"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { ActionForm, Field, SelectField, SubmitButton, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { createLeadAction } from "@/actions/leads";

export const SOURCE_OPTIONS = [
  { value: "walk_in", label: "Walk-in" },
  { value: "phone", label: "Phone call" },
  { value: "instagram", label: "Instagram" },
  { value: "referral", label: "Referral" },
  { value: "google", label: "Google" },
  { value: "website", label: "Website" },
  { value: "justdial", label: "Justdial" },
  { value: "other", label: "Other" },
];

export function NewLeadDialog({ defaultOpen, plans, today }: { defaultOpen: boolean; plans: string[]; today: string }) {
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus /> Add lead
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New enquiry</DialogTitle>
          <DialogDescription>Walk-in, call or social enquiry. A follow-up is set for today by default.</DialogDescription>
        </DialogHeader>
        <ActionForm action={createLeadAction} resetOnSuccess onSuccess={() => setOpen(false)} className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" name="name" required />
          <Field label="Mobile" name="phone" inputMode="tel" required />
          <SelectField label="Source" name="source" options={SOURCE_OPTIONS} />
          <SelectField label="Gender" name="gender" options={[{ value: "", label: "—" }, { value: "male", label: "Male" }, { value: "female", label: "Female" }, { value: "other", label: "Other" }]} />
          <SelectField label="Interested in" name="interest" options={[{ value: "", label: "Not sure yet" }, ...plans.map((p) => ({ value: p, label: p }))]} className="sm:col-span-2" />
          <Field label="Goal" name="goal" placeholder="e.g. lose 8 kg before wedding" className="sm:col-span-2" />
          <Field label="Next follow-up" name="nextFollowUp" type="date" defaultValue={today} />
          <Field label="Trial date (optional)" name="trialDate" type="date" />
          <TextField label="Notes" name="notes" rows={2} className="sm:col-span-2" />
          <SubmitButton className="sm:col-span-2">Save lead</SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
