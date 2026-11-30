import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatPhone } from "@/lib/phone";
import { fmtDate, fmtDateTime } from "@/lib/time";
import { titleCase } from "@/lib/utils-format";
import { ActionForm, Field, InlineAction, SelectField, SubmitButton, TextField } from "@/components/form";
import { KV, PageHeader, Section, StatusBadge } from "@/components/kit";
import { WaButton } from "@/components/wa";
import { Button } from "@/components/ui/button";
import { addLeadActivityAction, convertLeadAction, updateLeadAction } from "@/actions/leads";
import { leadDetail } from "@/server/leads";

export const metadata: Metadata = { title: "Lead" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("leads.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [d, staff] = await Promise.all([leadDetail(db, id), db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.active, true), inArray(users.role, ["owner", "manager", "front_desk"])))]);
  if (!d) notFound();
  const l = d.lead;
  const open = l.status !== "won" && l.status !== "lost";
  const names = new Map(staff.map((s) => [s.id, s.name]));
  return (
    <div className="max-w-5xl">
      <PageHeader
        title={l.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {formatPhone(l.phone)} <StatusBadge status={l.status} /> <StatusBadge status={d.score.temperature} label={`score ${d.score.score}`} />
          </span>
        }
        back={{ href: "/leads", label: "Leads" }}
        actions={
          <>
            <a href={`tel:+91${l.phone}`} className="rounded-lg border bg-white px-3 py-1.5 text-sm font-medium hover:bg-zinc-50">
              Call
            </a>
            <WaButton lead={l.id} template="leadFollowUp" />
            {l.memberId ? (
              <Button asChild variant="outline">
                <Link href={`/members/${l.memberId}`}>Open member</Link>
              </Button>
            ) : (
              open && can(user.role, "members.edit") && <InlineAction action={convertLeadAction} fields={{ id: l.id }} label="Convert to member & sell plan" variant="default" size="default" />
            )}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section title="Next best action" description="Rule-based lead score (explainable)">
            <p className="text-sm font-medium" data-testid="nba">
              → {d.score.nextAction}
            </p>
            <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
              {d.score.reasons.map((r) => (
                <li key={r}>• {r}</li>
              ))}
            </ul>
          </Section>
          {open && (
            <Section title="Log a follow-up">
              <ActionForm action={addLeadActivityAction} resetOnSuccess className="grid gap-3 sm:grid-cols-3">
                <input type="hidden" name="leadId" value={l.id} />
                <SelectField label="Type" name="type" options={[{ value: "call", label: "Call" }, { value: "whatsapp", label: "WhatsApp" }, { value: "visit", label: "Visit / trial" }, { value: "note", label: "Note" }]} />
                <Field label="Next follow-up" name="nextFollowUp" type="date" className="sm:col-span-2" />
                <TextField label="What happened?" name="note" rows={2} required className="sm:col-span-3" />
                <SubmitButton className="sm:col-span-3 sm:justify-self-start">Save</SubmitButton>
              </ActionForm>
            </Section>
          )}
          <Section title="History">
            <ol className="space-y-3 text-sm">
              {d.activities.map((a) => (
                <li key={a.id} className="flex gap-3">
                  <span className="mt-1 size-2 shrink-0 rounded-full bg-zinc-300" />
                  <div>
                    <p>
                      <b className="font-medium capitalize">{a.type}</b> — {a.note}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {fmtDateTime(a.at)}
                      {a.byUser && names.get(a.byUser) ? ` · ${names.get(a.byUser)}` : ""}
                    </p>
                  </div>
                </li>
              ))}
              <li className="flex gap-3">
                <span className="mt-1 size-2 shrink-0 rounded-full bg-zinc-300" />
                <p className="text-muted-foreground">
                  Enquiry created {fmtDateTime(l.createdAt)} via {titleCase(l.source)}
                </p>
              </li>
            </ol>
          </Section>
        </div>
        <div className="space-y-6">
          <Section title="Details">
            <KV className="sm:grid-cols-1" items={[["Interested in", l.interest], ["Goal", l.goal], ["Source", titleCase(l.source)], ["Trial", l.trialDate ? fmtDate(l.trialDate) : ""], ["Next follow-up", l.nextFollowUp ? fmtDate(l.nextFollowUp) : ""], ["Notes", l.notes]]} />
          </Section>
          {open && (
            <Section title="Update stage">
              <ActionForm action={updateLeadAction} className="grid gap-3">
                <input type="hidden" name="id" value={l.id} />
                <SelectField label="Stage" name="status" defaultValue={l.status} options={["new", "contacted", "trial", "negotiation", "lost"].map((s) => ({ value: s, label: titleCase(s) }))} />
                <SelectField label="If lost, why?" name="lostReason" options={[{ value: "", label: "—" }, ...["Too expensive", "Too far from home", "Joined another gym", "Timing doesn't suit", "Not interested now", "Unreachable"].map((r) => ({ value: r, label: r }))]} />
                <Field label="Trial date" name="trialDate" type="date" defaultValue={l.trialDate ?? ""} />
                <Field label="Next follow-up" name="nextFollowUp" type="date" defaultValue={l.nextFollowUp ?? ""} />
                <SelectField label="Assigned to" name="assignedTo" defaultValue={l.assignedTo ?? ""} options={[{ value: "", label: "—" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
                <SubmitButton>Update</SubmitButton>
              </ActionForm>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
