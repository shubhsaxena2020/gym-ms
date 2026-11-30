import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { invoices, members, messageLog, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { activeBranch } from "@/lib/branch";
import { formatINR } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { addDays, fmtDate, fmtDateTime, monthDay, nowMs, todayIST } from "@/lib/time";
import { EmptyState, PageHeader, Section } from "@/components/kit";
import { WaButton } from "@/components/wa";
import { MessageDrafter } from "@/components/message-drafter";
import { churnList, renewalsDue } from "@/server/stats";
import { aiKnownStatus } from "@/server/ai";

export const metadata: Metadata = { title: "WhatsApp" };

const LISTS = [
  ["renewal", "Renewals due"],
  ["expired", "Expired (30 days)"],
  ["dues", "Payment due"],
  ["inactive", "Not visiting"],
  ["birthday", "Birthdays"],
] as const;

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ list?: string }> }) {
  const user = await requirePage("messages.send");
  const sp = await searchParams;
  const list = LISTS.some(([k]) => k === sp.list) ? sp.list! : "renewal";
  const db = await getDb();
  const today = todayIST();
  const branchId = await activeBranch(user);
  const cfg = await getSettings(db, ["rules", "whatsapp", "gym", "ai"]);
  type Row = { id: string; name: string; phone: string; detail: string; template: string };
  let rows: Row[] = [];
  if (list === "renewal") rows = (await renewalsDue(db, branchId, today, addDays(today, cfg.rules.renewalReminderDays))).map((r) => ({ id: r.memberId, name: r.name, phone: r.phone, detail: `${r.planName} · ends ${fmtDate(r.endDate)}`, template: "renewal" }));
  else if (list === "expired") rows = (await renewalsDue(db, branchId, addDays(today, -30), addDays(today, -1))).map((r) => ({ id: r.memberId, name: r.name, phone: r.phone, detail: `${r.planName} · ended ${fmtDate(r.endDate)}`, template: "expired" }));
  else if (list === "dues") {
    const d = await db
      .select({ id: members.id, name: members.name, phone: members.phone, due: sql<number>`sum(${invoices.total} - ${invoices.paid})`, n: sql<number>`count(*)` })
      .from(invoices)
      .innerJoin(members, eq(members.id, invoices.memberId))
      .where(and(inArray(invoices.status, ["unpaid", "partial"]), isNull(members.deletedAt), branchId ? eq(invoices.branchId, branchId) : undefined))
      .groupBy(members.id, members.name, members.phone)
      .orderBy(desc(sql`sum(${invoices.total} - ${invoices.paid})`));
    rows = d.map((r) => ({ id: r.id, name: r.name, phone: r.phone, detail: `${formatINR(Number(r.due))} due on ${r.n} invoice(s)`, template: "paymentDue" }));
  } else if (list === "inactive") {
    rows = (await churnList(db, branchId, today))
      .filter((c) => c.endDate && c.endDate >= today && (!c.lastVisit || c.lastVisit <= addDays(today, -cfg.rules.inactiveAlertDays)))
      .map((c) => ({ id: c.memberId, name: c.name, phone: c.phone, detail: c.lastVisit ? `last visit ${fmtDate(c.lastVisit)}` : "never visited", template: "inactive" }));
  } else {
    const b = await db.select({ id: members.id, name: members.name, phone: members.phone, dob: members.dob }).from(members).where(and(isNull(members.deletedAt), sql`to_char(${members.dob}, 'MM-DD') = ${monthDay(today)}`, branchId ? eq(members.branchId, branchId) : undefined));
    rows = b.map((r) => ({ id: r.id, name: r.name, phone: r.phone, detail: "Birthday today", template: "birthday" }));
  }
  const [recent, ai] = await Promise.all([
    db.select({ m: messageLog, name: members.name, by: users.name }).from(messageLog).leftJoin(members, eq(members.id, messageLog.memberId)).leftJoin(users, eq(users.id, messageLog.byUser)).where(gte(messageLog.at, new Date(nowMs() - 7 * 86400_000))).orderBy(desc(messageLog.at)).limit(30),
    Promise.resolve(cfg.ai.enabled && cfg.ai.messageDrafts ? aiKnownStatus() : { ok: false, reason: "AI message drafts are switched off in Settings." }),
  ]);
  const sentToday = new Set(recent.filter((r) => r.m.at.getTime() > nowMs() - 86400_000).map((r) => `${r.m.memberId}:${r.m.template.split(":")[0]}`));
  return (
    <div>
      <PageHeader title="WhatsApp messages" description="Free click-to-chat: each button opens WhatsApp with the message ready. You press send. Templates are editable in Settings." />
      <div className="mb-4 flex gap-1.5 overflow-x-auto">
        {LISTS.map(([k, label]) => (
          <Link key={k} href={`?list=${k}`} className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${list === k ? "border-zinc-900 bg-zinc-900 text-white" : "bg-white hover:bg-zinc-50"}`}>
            {label}
          </Link>
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <Section title={`${LISTS.find(([k]) => k === list)![1]} (${rows.length})`} description={`Template: “${cfg.whatsapp[rows[0]?.template as keyof typeof cfg.whatsapp] ?? ""}”`}>
          {rows.length === 0 ? (
            <EmptyState title="Nobody on this list today" />
          ) : (
            <ul className="divide-y" data-testid="wa-list">
              {rows.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <Link href={`/members/${r.id}`} className="font-medium hover:underline">
                      {r.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {formatPhone(r.phone)} · {r.detail}
                    </p>
                  </div>
                  <span className="flex items-center gap-2">
                    {sentToday.has(`${r.id}:${r.template}`) && <span className="text-xs text-emerald-700">sent today</span>}
                    <WaButton member={r.id} template={r.template} label="Send" />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <div className="space-y-6">
          <MessageDrafter aiOk={ai.ok} aiReason={ai.reason} gym={cfg.gym.shortName} />
          <Section title="Sent in the last 7 days">
            <ul className="space-y-1.5 text-xs">
              {recent.length === 0 && <li className="text-muted-foreground">Nothing yet.</li>}
              {recent.map((r) => (
                <li key={r.m.id} className="flex justify-between gap-2">
                  <span className="truncate">
                    {r.name ?? "Lead"} · {r.m.template}
                  </span>
                  <span className="shrink-0 text-muted-foreground">
                    {fmtDateTime(r.m.at)} · {r.by}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
