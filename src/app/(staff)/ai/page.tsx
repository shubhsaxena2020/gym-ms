import type { Metadata } from "next";
import { desc } from "drizzle-orm";
import { getDb } from "@/db";
import { aiInteractions } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { fmtDateTime } from "@/lib/time";
import { PageHeader, Section, StatusBadge } from "@/components/kit";
import { AskData } from "@/components/ask-data";
import { aiKnownStatus, AI_MODEL } from "@/server/ai";

export const metadata: Metadata = { title: "AI assistant" };

export default async function AiPage() {
  await requirePage("ai.analytics");
  const db = await getDb();
  const recent = await db.select().from(aiInteractions).orderBy(desc(aiInteractions.at)).limit(15);
  const st = aiKnownStatus();
  return (
    <div className="max-w-5xl">
      <PageHeader title="AI assistant" description="Ask questions about your gym. Answers use only aggregated numbers (no names or phone numbers leave the system)." />
      <div className="mb-4 rounded-lg border bg-white px-4 py-3 text-sm">
        <b>Status:</b> {st.ok ? `AI ready (${AI_MODEL}). If the provider fails, answers fall back to built-in rules.` : st.reason}
      </div>
      <AskData />
      <Section title="Recent AI activity" description="Every AI call is logged with the staff decision" className="mt-6">
        <ul className="divide-y text-sm">
          {recent.length === 0 && <li className="py-2 text-muted-foreground">No AI calls yet.</li>}
          {recent.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 py-2">
              <span className="min-w-0 truncate">
                <b className="font-medium">{r.feature.replace("_", " ")}</b> <span className="text-muted-foreground">· {r.model} · {r.latencyMs} ms</span>
                {r.decision === "error" && <span className="block truncate text-xs text-red-700">{r.output.slice(0, 160)}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                {fmtDateTime(r.at)} <StatusBadge status={r.decision === "error" ? "expired" : r.decision === "pending" ? "new" : "active"} label={r.decision} />
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
