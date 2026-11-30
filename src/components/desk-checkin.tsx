"use client";

import * as React from "react";
import { useActionState } from "react";
import { CheckCircle2, AlertTriangle, XCircle, ScanLine } from "lucide-react";
import { SubmitButton } from "@/components/form";
import { MemberPicker } from "@/components/member-picker";
import { Input } from "@/components/ui/input";
import { deskCheckInAction } from "@/actions/attendance";
import type { ActionState } from "@/lib/action";

export function DeskCheckIn({ canOverride }: { canOverride: boolean }) {
  const [state, action] = useActionState(deskCheckInAction, {} as ActionState);
  const [mode, setMode] = React.useState<"scan" | "search">("scan");
  const scanRef = React.useRef<HTMLInputElement>(null);
  const formRef = React.useRef<HTMLFormElement>(null);
  const data = state.data as { status?: string; memberId?: string } | undefined;
  const blocked = data?.status === "blocked";
  React.useEffect(() => {
    if (!state.ok && !state.error) return;
    if (!blocked && scanRef.current) scanRef.current.value = "";
    scanRef.current?.focus();
  }, [state, blocked]);
  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 text-sm" role="tablist">
        {(["scan", "search"] as const).map((m) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={`flex-1 rounded-md py-1.5 font-medium ${mode === m ? "bg-white shadow-sm" : "text-muted-foreground"}`}>
            {m === "scan" ? "Scan / code / mobile" : "Search by name"}
          </button>
        ))}
      </div>
      <form ref={formRef} action={action} className="space-y-3">
        {mode === "scan" ? (
          <div className="relative">
            <ScanLine className="pointer-events-none absolute top-3 left-3 size-5 text-muted-foreground" />
            <Input ref={scanRef} name="scan" autoFocus placeholder="Scan member QR, or type code (FBC-0001) / mobile" className="h-11 pl-10 text-base" aria-label="Scan or type member code" data-testid="scan-input" autoComplete="off" />
          </div>
        ) : (
          <MemberPicker key={blocked ? "blocked" : String((data as { at?: unknown } | undefined)?.at ?? "")} autoFocus />
        )}
        {blocked && canOverride && data?.memberId && <input type="hidden" name="memberId" value={data.memberId} />}
        {blocked && canOverride && <Input name="override" placeholder="Override reason (e.g. paying today)" aria-label="Override reason" required />}
        <SubmitButton className="h-10 w-full" pendingText="Checking in…">
          {blocked && canOverride ? "Override & check in" : "Check in"}
        </SubmitButton>
      </form>
      {(state.ok || state.error) && (
        <div
          role="status"
          data-testid="checkin-result"
          className={`flex items-start gap-3 rounded-xl border p-4 ${state.error ? "border-red-200 bg-red-50 text-red-900" : data?.status === "duplicate" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}
        >
          {state.error ? <XCircle className="size-6 shrink-0" /> : data?.status === "duplicate" ? <AlertTriangle className="size-6 shrink-0" /> : <CheckCircle2 className="size-6 shrink-0" />}
          <p className="text-sm font-medium">{state.error ?? state.message}</p>
        </div>
      )}
    </div>
  );
}
