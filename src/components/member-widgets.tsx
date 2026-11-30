"use client";

import * as React from "react";
import { useActionState } from "react";
import { toast } from "sonner";
import { KeyRound, Ruler, ScanLine, Snowflake, Upload, Repeat, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ActionForm, Field, FormMessage, SelectField, SubmitButton, TextField } from "@/components/form";
import { MemberPicker } from "@/components/member-picker";
import type { ActionState } from "@/lib/action";
import { addMeasurementAction, cancelMembershipAction, freezeAction, portalAccessAction, transferAction, uploadDocumentAction } from "@/actions/members";
import { deskCheckInAction } from "@/actions/attendance";

function useDialog() {
  const [open, setOpen] = React.useState(false);
  return { open, setOpen, close: () => setOpen(false) };
}

export function FreezeDialog({ membershipId, daysLeft, minDays, today }: { membershipId: string; daysLeft: number; minDays: number; today: string }) {
  const d = useDialog();
  return (
    <Dialog open={d.open} onOpenChange={d.setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={daysLeft <= 0}>
          <Snowflake /> Freeze
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Freeze membership</DialogTitle>
          <DialogDescription>
            {daysLeft} freeze day(s) left on this plan. Minimum {minDays} days. The end date moves forward by the frozen days; check-in is blocked while frozen.
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={freezeAction} onSuccess={d.close} className="grid gap-3">
          <input type="hidden" name="membershipId" value={membershipId} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start date" name="start" type="date" defaultValue={today} min={today} required />
            <Field label="Days" name="days" type="number" min={minDays} max={daysLeft} defaultValue={Math.min(daysLeft, Math.max(minDays, 7))} required />
          </div>
          <Field label="Reason" name="reason" placeholder="e.g. travelling, medical" required />
          <SubmitButton>Freeze</SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

export function TransferDialog({ membershipId, fromMemberId, fee }: { membershipId: string; fromMemberId: string; fee: number }) {
  const d = useDialog();
  return (
    <Dialog open={d.open} onOpenChange={d.setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Repeat /> Transfer
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Transfer remaining days</DialogTitle>
          <DialogDescription>The other member gets access from today until the current end date. This membership ends yesterday.{fee ? ` Transfer fee per settings: ₹${fee / 100}.` : ""}</DialogDescription>
        </DialogHeader>
        <ActionForm action={transferAction} onSuccess={d.close} className="grid gap-3">
          <input type="hidden" name="membershipId" value={membershipId} />
          <MemberPicker name="toMemberId" excludeId={fromMemberId} placeholder="Search the member receiving the days" />
          <SubmitButton>Transfer</SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

export function CancelMembershipDialog({ membershipId }: { membershipId: string }) {
  const d = useDialog();
  return (
    <Dialog open={d.open} onOpenChange={d.setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="text-red-700">
          <Ban /> Cancel
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancel membership</DialogTitle>
          <DialogDescription>Access stops immediately. Money is not refunded automatically — refund from the invoice if needed.</DialogDescription>
        </DialogHeader>
        <ActionForm action={cancelMembershipAction} onSuccess={d.close} className="grid gap-3">
          <input type="hidden" name="membershipId" value={membershipId} />
          <Field label="Reason" name="reason" required />
          <SubmitButton variant="destructive">Cancel membership</SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

export function MeasurementDialog({ memberId, today }: { memberId: string; today: string }) {
  const d = useDialog();
  return (
    <Dialog open={d.open} onOpenChange={d.setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Ruler /> Add measurement
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Body measurements</DialogTitle>
          <DialogDescription>Fill what you measured; leave the rest empty.</DialogDescription>
        </DialogHeader>
        <ActionForm action={addMeasurementAction} onSuccess={d.close} className="grid gap-3">
          <input type="hidden" name="memberId" value={memberId} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date" name="date" type="date" defaultValue={today} max={today} required />
            <Field label="Weight (kg)" name="weight" inputMode="decimal" />
            <Field label="Body fat (%)" name="bodyFat" inputMode="decimal" />
            <Field label="Chest (cm)" name="chest" inputMode="decimal" />
            <Field label="Waist (cm)" name="waist" inputMode="decimal" />
            <Field label="Hips (cm)" name="hips" inputMode="decimal" />
            <Field label="Arm (cm)" name="arm" inputMode="decimal" />
            <Field label="Thigh (cm)" name="thigh" inputMode="decimal" />
          </div>
          <TextField label="Notes" name="notes" rows={2} />
          <SubmitButton>Save</SubmitButton>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}

export function DocumentUpload({ memberId }: { memberId: string }) {
  return (
    <ActionForm action={uploadDocumentAction} resetOnSuccess className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <input type="hidden" name="memberId" value={memberId} />
      <SelectField label="Type" name="kind" options={[{ value: "id_proof", label: "ID proof" }, { value: "medical", label: "Medical certificate" }, { value: "consent", label: "Signed consent / waiver" }, { value: "other", label: "Other" }]} className="sm:w-48" />
      <div className="grid flex-1 gap-1.5">
        <label htmlFor="doc-file" className="text-sm font-medium">
          File (JPEG, PNG, WebP or PDF, max 2 MB)
        </label>
        <input id="doc-file" type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" required className="text-sm file:mr-3 file:rounded-md file:border file:bg-white file:px-2.5 file:py-1 file:text-sm" />
      </div>
      <SubmitButton variant="outline">
        <Upload /> Upload
      </SubmitButton>
    </ActionForm>
  );
}

export function PortalAccess({ memberId, hasLogin }: { memberId: string; hasLogin: boolean }) {
  const [state, action] = useActionState(portalAccessAction, {} as ActionState);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="memberId" value={memberId} />
      <SubmitButton variant="outline" size="sm" pendingText="Creating…">
        <KeyRound /> {hasLogin ? "Reset portal PIN" : "Create portal login"}
      </SubmitButton>
      {state.ok ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-sm text-emerald-900" data-testid="portal-pin">
          {state.message}
        </p>
      ) : (
        <FormMessage state={state} />
      )}
    </form>
  );
}

/** Check-in button on the profile; managers can override a blocked check-in with a reason. */
export function QuickCheckIn({ memberId, canOverride }: { memberId: string; canOverride: boolean }) {
  const [state, action] = useActionState(deskCheckInAction, {} as ActionState);
  const last = React.useRef<ActionState | null>(null);
  React.useEffect(() => {
    if (state === last.current) return;
    last.current = state;
    if (state.ok && state.message) toast.success(state.message);
    if (state.error) toast.error(state.error);
  }, [state]);
  const blocked = Boolean(state.error && (state.data as { status?: string } | undefined)?.status === "blocked");
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="memberId" value={memberId} />
      {blocked && canOverride && <input name="override" placeholder="Override reason" className="h-8 rounded-lg border px-2 text-sm" required aria-label="Override reason" />}
      <SubmitButton size="sm" pendingText="Checking in…">
        <ScanLine /> {blocked && canOverride ? "Override & check in" : "Check in"}
      </SubmitButton>
    </form>
  );
}
