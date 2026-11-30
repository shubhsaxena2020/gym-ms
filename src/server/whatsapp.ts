import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { checkIns, invoices, leads, members, memberships } from "@/db/schema";
import { formatINR } from "@/lib/money";
import { fillTemplate, firstName } from "@/lib/phone";
import type { SettingValue } from "@/lib/settings";
import { daysBetween, fmtDate, todayIST } from "@/lib/time";
import { memberStatus } from "./memberships";

export const TEMPLATE_KEYS = ["renewal", "expired", "paymentDue", "birthday", "inactive", "welcome", "leadFollowUp"] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const TEMPLATE_LABEL: Record<TemplateKey, string> = {
  renewal: "Renewal reminder",
  expired: "Expired — win back",
  paymentDue: "Payment due",
  birthday: "Birthday wish",
  inactive: "Haven't seen you",
  welcome: "Welcome",
  leadFollowUp: "Lead follow-up",
};

/** Builds the message for a member/lead from the gym's templates (server-side, single source of truth). */
export async function buildMessage(
  db: DB,
  input: { template: TemplateKey; memberId?: string; leadId?: string },
  cfg: { gym: SettingValue<"gym">; whatsapp: SettingValue<"whatsapp"> },
): Promise<{ phone: string; text: string } | null> {
  const tpl = cfg.whatsapp[input.template];
  const vars: Record<string, string | number> = { gym: cfg.gym.shortName };
  if (input.leadId) {
    const [l] = await db.select().from(leads).where(eq(leads.id, input.leadId)).limit(1);
    if (!l) return null;
    vars.name = firstName(l.name);
    return { phone: l.phone, text: fillTemplate(tpl, vars) };
  }
  if (!input.memberId) return null;
  const [[m], ms, dues, [lv]] = await Promise.all([
    db.select().from(members).where(eq(members.id, input.memberId)).limit(1),
    db.select().from(memberships).where(eq(memberships.memberId, input.memberId)),
    db
      .select({ number: invoices.number, total: invoices.total, paid: invoices.paid })
      .from(invoices)
      .where(and(eq(invoices.memberId, input.memberId), inArray(invoices.status, ["unpaid", "partial"])))
      .orderBy(desc(invoices.date))
      .limit(5),
    db.select({ d: sql<string | null>`max(${checkIns.date})::text` }).from(checkIns).where(eq(checkIns.memberId, input.memberId)),
  ]);
  if (!m) return null;
  const st = memberStatus(ms, todayIST());
  const lastVisitDays = lv?.d ? daysBetween(lv.d, todayIST()) : "many";
  Object.assign(vars, {
    name: firstName(m.name),
    code: m.code,
    plan: st.current?.planName ?? "",
    end: st.endDate ? fmtDate(st.endDate) : "",
    days: input.template === "inactive" ? lastVisitDays : st.endDate ? Math.max(0, daysBetween(todayIST(), st.endDate) + (input.template === "expired" ? 0 : 1)) : "",
    due: formatINR(dues.reduce((s, d) => s + d.total - d.paid, 0)),
    invoice: dues.map((d) => d.number).join(", "),
  });
  return { phone: m.phone, text: fillTemplate(tpl, vars) };
}
