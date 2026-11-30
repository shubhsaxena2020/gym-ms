import { desc, eq, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { leadActivities, leads } from "@/db/schema";
import { daysBetween, istDate, todayIST } from "@/lib/time";
import { leadScore } from "./scoring";

export async function leadsWithScores(db: DB, branchId: string | null, today = todayIST()) {
  const [rows, acts] = await Promise.all([
    db.select().from(leads).where(branchId ? eq(leads.branchId, branchId) : undefined).orderBy(desc(leads.createdAt)).limit(500),
    db.select({ leadId: leadActivities.leadId, n: sql<number>`count(*) filter (where ${leadActivities.type} <> 'status')::int` }).from(leadActivities).groupBy(leadActivities.leadId),
  ]);
  const an = new Map(acts.map((a) => [a.leadId, Number(a.n)]));
  return rows.map((l) => ({ ...l, activities: an.get(l.id) ?? 0, score: scoreFor(l, an.get(l.id) ?? 0, today) }));
}

export function scoreFor(l: typeof leads.$inferSelect, activities: number, today = todayIST()) {
  return leadScore({
    source: l.source,
    status: l.status,
    ageDays: daysBetween(istDate(l.createdAt), today),
    activities,
    followUpOverdueDays: l.nextFollowUp && l.nextFollowUp < today ? daysBetween(l.nextFollowUp, today) : null,
    trialDate: l.trialDate,
    today,
    hasGoal: Boolean(l.goal),
  });
}

export async function leadDetail(db: DB, id: string) {
  const [[l], acts] = await Promise.all([db.select().from(leads).where(eq(leads.id, id)).limit(1), db.select().from(leadActivities).where(eq(leadActivities.leadId, id)).orderBy(desc(leadActivities.at))]);
  if (!l) return null;
  return { lead: l, activities: acts, score: scoreFor(l, acts.filter((a) => a.type !== "status").length) };
}

export const leadOpen = (status: string) => status !== "won" && status !== "lost";
