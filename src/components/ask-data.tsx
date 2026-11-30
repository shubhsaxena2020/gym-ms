"use client";

import * as React from "react";
import { useActionState } from "react";
import { Bot, Send } from "lucide-react";
import { SubmitButton } from "@/components/form";
import { Input } from "@/components/ui/input";
import { askDataAction } from "@/actions/ai";
import type { ActionState } from "@/lib/action";

const SUGGESTIONS = ["How much did we collect this month?", "Who is at risk of leaving and why?", "How many renewals are due this week?", "When is the gym busiest?", "Which plan sells best?", "What is our profit this month?", "How are leads converting?", "How much commission do trainers have this month?"];

export function AskData() {
  const [state, action] = useActionState(askDataAction, {} as ActionState);
  const [q, setQ] = React.useState("");
  const formRef = React.useRef<HTMLFormElement>(null);
  const data = state.data as { answer?: string; source?: string; note?: string; stats?: unknown } | undefined;
  return (
    <section className="rounded-xl border bg-white p-5">
      <form ref={formRef} action={action} className="flex gap-2">
        <Input name="question" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about revenue, renewals, churn, leads, busy hours…" className="h-10" aria-label="Your question" data-testid="ask-input" />
        <SubmitButton className="h-10" pendingText="Thinking…">
          <Send /> Ask
        </SubmitButton>
      </form>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            className="rounded-full border px-2.5 py-1 text-xs hover:bg-zinc-50"
            onClick={() => {
              setQ(s);
              requestAnimationFrame(() => formRef.current?.requestSubmit());
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {state.error && <p className="mt-4 text-sm text-red-700">{state.error}</p>}
      {data?.answer && (
        <div className="mt-5 rounded-lg border bg-zinc-50 p-4" data-testid="ask-answer">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Bot className="size-4" /> {data.source === "ai" ? "AI answer (from aggregated stats)" : "Answer from built-in rules"}
          </p>
          <p className="text-sm whitespace-pre-line">{data.answer}</p>
          {data.note && <p className="mt-2 text-xs text-amber-700">{data.note}</p>}
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer text-muted-foreground">Show the data used</summary>
            <pre className="mt-2 max-h-72 overflow-auto rounded bg-white p-2">{JSON.stringify(data.stats, null, 2)}</pre>
          </details>
        </div>
      )}
    </section>
  );
}
