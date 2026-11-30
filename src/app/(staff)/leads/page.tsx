import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { plans } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { formatPhone } from "@/lib/phone";
import { daysBetween, fmtDate, istDate, todayIST } from "@/lib/time";
import { titleCase } from "@/lib/utils-format";
import { PageHeader, Section, StatCard, StatusBadge } from "@/components/kit";
import { NewLeadDialog } from "@/components/lead-form";
import { WaButton } from "@/components/wa";
import { leadsWithScores } from "@/server/leads";

export const metadata: Metadata = { title: "Leads" };

const STAGES = [
  ["new", "New"],
  ["contacted", "Contacted"],
  ["trial", "Trial"],
  ["negotiation", "Negotiation"],
] as const;

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ new?: string; view?: string }> }) {
  const user = await requirePage("leads.view");
  const sp = await searchParams;
  const db = await getDb();
  const today = todayIST();
  const [all, planRows] = await Promise.all([leadsWithScores(db, await activeBranch(user), today), db.select({ name: plans.name }).from(plans).where(eq(plans.active, true)).orderBy(asc(plans.sort))]);
  const open = all.filter((l) => l.status !== "won" && l.status !== "lost");
  const due = open.filter((l) => l.nextFollowUp && l.nextFollowUp <= today).sort((a, b) => b.score.score - a.score.score);
  const last30 = all.filter((l) => daysBetween(istDate(l.createdAt), today) < 30);
  const won30 = last30.filter((l) => l.status === "won").length;
  const closed = all.filter((l) => l.status === "won" || l.status === "lost").slice(0, 30);
  return (
    <div>
      <PageHeader title="Leads & enquiries" description="Walk-ins, calls and website enquiries. Scores and next steps are explainable rules, not guesses." actions={<NewLeadDialog defaultOpen={sp.new === "1"} plans={planRows.map((p) => p.name)} today={today} />} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Open leads" value={open.length} />
        <StatCard label="Follow-ups due" value={due.length} tone={due.length ? "warn" : "default"} />
        <StatCard label="New (30 days)" value={last30.length} />
        <StatCard label="Conversion (30 days)" value={last30.length ? `${Math.round((won30 / last30.length) * 100)}%` : "—"} sub={`${won30} won`} tone="good" />
      </div>
      <Section title={`Follow up today (${due.length})`} description="Highest score first" className="mb-6">
        {due.length === 0 ? (
          <p className="text-sm text-muted-foreground">You are all caught up.</p>
        ) : (
          <ul className="divide-y" data-testid="followups">
            {due.slice(0, 15).map((l) => (
              <li key={l.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/leads/${l.id}`} className="font-medium hover:underline">
                    {l.name}
                  </Link>{" "}
                  <StatusBadge status={l.score.temperature} label={`${l.score.score} · ${l.score.temperature}`} /> <StatusBadge status={l.status} />
                  <p className="text-xs text-muted-foreground">
                    {formatPhone(l.phone)} · {titleCase(l.source)} {l.interest ? `· ${l.interest}` : ""} {l.nextFollowUp && l.nextFollowUp < today ? `· overdue ${daysBetween(l.nextFollowUp, today)} d` : ""}
                  </p>
                  <p className="text-xs text-zinc-700">→ {l.score.nextAction}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <a href={`tel:+91${l.phone}`} className="rounded-md border px-2 py-1 text-xs font-medium hover:bg-zinc-50">
                    Call
                  </a>
                  <WaButton lead={l.id} template="leadFollowUp" />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4" data-testid="pipeline">
        {STAGES.map(([k, label]) => {
          const col = open.filter((l) => l.status === k).sort((a, b) => b.score.score - a.score.score);
          return (
            <div key={k} className="rounded-xl border bg-zinc-100/60 p-2">
              <p className="flex items-center justify-between px-2 py-1.5 text-xs font-semibold tracking-wide text-zinc-600 uppercase">
                {label} <span className="rounded-full bg-white px-2 py-0.5 text-zinc-700">{col.length}</span>
              </p>
              <ul className="space-y-2">
                {col.slice(0, 25).map((l) => (
                  <li key={l.id}>
                    <Link href={`/leads/${l.id}`} className="block rounded-lg border bg-white p-3 shadow-xs hover:border-zinc-300">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium">{l.name}</span>
                        <StatusBadge status={l.score.temperature} label={String(l.score.score)} />
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {titleCase(l.source)}
                        {l.interest ? ` · ${l.interest}` : ""}
                      </p>
                      {l.nextFollowUp && <p className={`mt-1 text-xs ${l.nextFollowUp < today ? "text-red-700" : l.nextFollowUp === today ? "text-amber-700" : "text-muted-foreground"}`}>Follow-up {l.nextFollowUp === today ? "today" : fmtDate(l.nextFollowUp)}</p>}
                    </Link>
                  </li>
                ))}
                {col.length === 0 && <li className="px-2 py-4 text-center text-xs text-muted-foreground">Empty</li>}
              </ul>
            </div>
          );
        })}
      </div>
      <Section title="Recently closed" className="mt-6">
        <ul className="divide-y text-sm">
          {closed.map((l) => (
            <li key={l.id} className="flex items-center justify-between py-2">
              <Link href={`/leads/${l.id}`} className="hover:underline">
                {l.name}
              </Link>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {l.lostReason}
                <StatusBadge status={l.status} />
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
