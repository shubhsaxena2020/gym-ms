"use client";

import * as React from "react";
import { useActionState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { qrCheckInAction } from "@/actions/attendance";
import type { ActionState } from "@/lib/action";

/** Submits the check-in once on load (a POST via server action — never a GET side effect). */
export function AutoCheckIn({ b, t }: { b: string; t: string }) {
  const [state, action, pending] = useActionState(qrCheckInAction, {} as ActionState);
  const ref = React.useRef<HTMLFormElement>(null);
  const sent = React.useRef(false);
  React.useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    ref.current?.requestSubmit();
  }, []);
  const status = (state.data as { status?: string } | undefined)?.status;
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center text-center" data-testid="qr-checkin">
      <form ref={ref} action={action} className="hidden">
        <input type="hidden" name="b" value={b} />
        <input type="hidden" name="t" value={t} />
      </form>
      {pending || (!state.ok && !state.error) ? (
        <>
          <Loader2 className="size-14 animate-spin text-zinc-400" />
          <p className="mt-4 text-lg font-semibold">Checking you in…</p>
        </>
      ) : state.error ? (
        <>
          <XCircle className="size-16 text-red-600" />
          <p className="mt-4 text-lg font-semibold">Couldn&apos;t check in</p>
          <p className="mt-1 max-w-xs text-sm text-muted-foreground" data-testid="qr-result">
            {state.error}
          </p>
        </>
      ) : (
        <>
          <CheckCircle2 className={`size-20 ${status === "duplicate" ? "text-amber-500" : "text-emerald-600"}`} />
          <p className="mt-4 text-2xl font-semibold">{status === "duplicate" ? "Already checked in" : "You're in! 💪"}</p>
          <p className="mt-1 max-w-xs text-sm text-muted-foreground" data-testid="qr-result">
            {state.message}
          </p>
        </>
      )}
      <Link href="/m" className="mt-8 rounded-full border bg-white px-5 py-2 text-sm font-medium">
        Go to my home
      </Link>
    </div>
  );
}
