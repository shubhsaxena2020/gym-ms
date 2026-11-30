import type { DB } from "@/db";
import { addDays, todayIST, WEEKDAYS } from "@/lib/time";
import { attendanceHeatmap, churnList, dashboardStats, reportData } from "./stats";

const r = (paise: number) => Math.round(paise / 100);

/** Aggregated, non-identifying statistics (rupees, counts) used by "ask your gym data". */
export async function gymStats(db: DB, branchId: string | null, today = todayIST()) {
  const monthStart = today.slice(0, 8) + "01";
  const [d, month, last90, churn, heat] = await Promise.all([
    dashboardStats(db, branchId, today),
    reportData(db, branchId, monthStart, today),
    reportData(db, branchId, addDays(today, -89), today),
    churnList(db, branchId, today),
    attendanceHeatmap(db, branchId, 8, today),
  ]);
  let peak = { day: "", hour: 0, avg: 0 };
  heat.forEach((row, dow) => row.forEach((v, h) => v > peak.avg && (peak = { day: WEEKDAYS[dow], hour: h, avg: Math.round(v * 10) / 10 })));
  const quietEvening = heat.map((row, dow) => ({ day: WEEKDAYS[dow], v: row.slice(17, 21).reduce((a, b) => a + b, 0) })).sort((a, b) => a.v - b.v)[0];
  return {
    today,
    members: { active: d.activeMembers, newThisMonth: d.newMembersMonth, checkInsToday: d.checkinsToday, onFloorNow: d.onFloor },
    money_rupees: {
      collectedToday: r(d.collectedToday),
      collectedThisMonth: r(month.collected),
      expensesThisMonth: r(month.expenseTotal),
      profitThisMonth: r(month.profit),
      collectedLast90Days: r(last90.collected),
      expensesLast90Days: r(last90.expenseTotal),
      outstandingDues: r(d.dues),
      invoicesWithDues: d.duesCount,
      byPaymentModeThisMonth: Object.fromEntries(month.byMode.map((m) => [m.mode, r(m.total)])),
      revenueByMonth: last90.byMonth.map((m) => ({ month: m.month, collected: r(m.collected - m.refunds) })),
      topPlansLast90Days: last90.plansSold.slice(0, 5).map((p) => ({ plan: p.plan, sold: p.count, revenue: r(p.revenue) })),
      expensesByCategoryLast90Days: Object.fromEntries(last90.expenses.map((e) => [e.category, r(e.total)])),
    },
    renewals: { dueNext7Days: d.renewals.length },
    churn: { high: churn.filter((c) => c.risk.level === "high").length, medium: churn.filter((c) => c.risk.level === "medium").length, topReasons: topReasons(churn.flatMap((c) => (c.risk.level !== "low" ? c.risk.reasons : []))) },
    leads: { newLast7Days: d.newLeads, followUpsDue: d.followUpsDue, funnelLast90Days: last90.funnel, sourcesLast90Days: last90.sources },
    trainers: { commissionThisMonth: month.commissions.map((c) => ({ trainer: c.name, sessions: c.sessions, commission: r(c.commission) })) },
    attendance: { busiest: `${peak.day} ${peak.hour}:00 (avg ${peak.avg} check-ins)`, quietestEvening: quietEvening?.day ?? "" },
  };
}

function topReasons(reasons: string[]) {
  const buckets: Record<string, number> = {};
  for (const x of reasons) {
    const k = /No visit|Has not visited/.test(x) ? "Not visiting" : /dropped|down/.test(x) ? "Visits dropping" : /expired|ends in/.test(x) ? "Membership ending/expired" : /balance/.test(x) ? "Unpaid balance" : /PT/.test(x) ? "Unused PT" : /New member/.test(x) ? "New-member onboarding" : null;
    if (k) buckets[k] = (buckets[k] ?? 0) + 1;
  }
  return Object.entries(buckets).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} (${v})`);
}

type Stats = Awaited<ReturnType<typeof gymStats>>;
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Model-free answers for common questions (used when AI is unavailable). */
export function answerWithoutAi(q: string, s: Stats): string | null {
  const t = q.toLowerCase();
  if (/profit|p&l|expense|spend/.test(t)) return `This month: collected ${inr(s.money_rupees.collectedThisMonth)}, expenses ${inr(s.money_rupees.expensesThisMonth)}, so profit is ${inr(s.money_rupees.profitThisMonth)}. Last 90 days: ${inr(s.money_rupees.collectedLast90Days)} in, ${inr(s.money_rupees.expensesLast90Days)} out.`;
  if (/revenue|collect|income|earn|sales|money/.test(t)) return `Collected today: ${inr(s.money_rupees.collectedToday)}. This month: ${inr(s.money_rupees.collectedThisMonth)} (${Object.entries(s.money_rupees.byPaymentModeThisMonth).map(([k, v]) => `${k.toUpperCase()} ${inr(v)}`).join(", ") || "no payments yet"}).`;
  if (/due|pending|outstanding|unpaid|balance/.test(t)) return `${inr(s.money_rupees.outstandingDues)} is outstanding across ${s.money_rupees.invoicesWithDues} invoice(s). Open WhatsApp → Payment due to remind them.`;
  if (/renew|expir/.test(t)) return `${s.renewals.dueNext7Days} membership(s) end in the next 7 days without a renewal. Open WhatsApp → Renewals due.`;
  if (/churn|risk|leav|quit|drop/.test(t)) return `${s.churn.high} member(s) are high risk and ${s.churn.medium} medium. Main reasons: ${s.churn.topReasons.join(", ") || "none"}. See Reports → Churn risk.`;
  if (/lead|enquir|conver|trial/.test(t)) return `${s.leads.newLast7Days} new lead(s) this week, ${s.leads.followUpsDue} follow-up(s) due. Last 90 days by stage: ${Object.entries(s.leads.funnelLast90Days).map(([k, v]) => `${k} ${v}`).join(", ")}.`;
  if (/bus(y|iest)|peak|crowd|rush|quiet|time/.test(t)) return `Busiest slot: ${s.attendance.busiest}. Quietest evenings: ${s.attendance.quietestEvening}.`;
  if (/trainer|commission|pt/.test(t)) return s.trainers.commissionThisMonth.length ? s.trainers.commissionThisMonth.map((c) => `${c.trainer}: ${c.sessions} sessions, ${inr(c.commission)}`).join("; ") : "No PT sessions completed this month yet.";
  if (/plan|popular|sell/.test(t)) return s.money_rupees.topPlansLast90Days.map((p) => `${p.plan}: ${p.sold} sold (${inr(p.revenue)})`).join("; ") || "No plan sales in the last 90 days.";
  if (/member|active|joined|new/.test(t)) return `${s.members.active} active members; ${s.members.newThisMonth} joined this month; ${s.members.checkInsToday} check-ins today.`;
  return null;
}
