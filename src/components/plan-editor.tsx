"use client";

import * as React from "react";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { Textarea } from "@/components/ui/textarea";
import { savePlanAction } from "@/actions/fitness";

export function PlanEditor({ id, title, text }: { id: string; title: string; text: string }) {
  const [open, setOpen] = React.useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-4 text-sm font-medium underline">
        Edit plan
      </button>
    );
  return (
    <ActionForm action={savePlanAction} onSuccess={() => setOpen(false)} className="mt-4 grid gap-3 border-t pt-4">
      <input type="hidden" name="id" value={id} />
      <Field label="Title" name="title" defaultValue={title} required />
      <div className="grid gap-1.5">
        <label htmlFor={`plan-${id}`} className="text-sm font-medium">
          Plan
        </label>
        <Textarea id={`plan-${id}`} name="text" defaultValue={text} rows={16} className="font-mono text-xs" />
        <p className="text-xs text-muted-foreground">Workout lines: Exercise | sets | reps | rest. Diet: &quot;## 08:30 Breakfast&quot; then &quot;- item&quot; lines.</p>
      </div>
      <div className="flex gap-2">
        <SubmitButton>Save plan</SubmitButton>
        <button type="button" className="text-sm text-muted-foreground" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </ActionForm>
  );
}
