"use client";

import * as React from "react";
import { ActionForm, Field, FormMessage, SelectField, SubmitButton } from "@/components/form";
import { publicEnquiryAction } from "@/actions/leads";

export function EnquiryForm() {
  const tRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (tRef.current) tRef.current.value = String(Date.now());
  }, []);
  return (
    <ActionForm action={publicEnquiryAction} toastOnSuccess={false} className="mt-5 grid gap-3">
      {(state) =>
        state.ok ? (
          <FormMessage state={state} />
        ) : (
          <>
            <input ref={tRef} type="hidden" name="t" defaultValue="0" />
            <div aria-hidden className="absolute -left-[9999px]">
              <label>
                Website <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            <Field label="Your name" name="name" required autoComplete="name" />
            <Field label="Mobile number" name="phone" required inputMode="tel" autoComplete="tel" />
            <Field label="Your goal (optional)" name="goal" placeholder="e.g. lose weight, build muscle" />
            <SelectField label="Best time to call" name="preferredTime" options={[{ value: "", label: "Any time" }, { value: "morning", label: "Morning" }, { value: "afternoon", label: "Afternoon" }, { value: "evening", label: "Evening" }]} />
            <SubmitButton className="h-10">Request a call back</SubmitButton>
          </>
        )
      }
    </ActionForm>
  );
}
