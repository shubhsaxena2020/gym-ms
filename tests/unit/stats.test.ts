import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb, rowsOf, type DB } from "@/db";
import { todayIST } from "@/lib/time";
import { attendanceHeatmap, churnList, dashboardStats, reportData } from "@/server/stats";
import { answerWithoutAi, gymStats } from "@/server/insights";
import { listMembers } from "@/server/members";
import { leadsWithScores } from "@/server/leads";
import { buildMessage } from "@/server/whatsapp";
import { DEFAULT_SETTINGS } from "@/lib/settings";

let db: DB;
beforeAll(async () => {
  db = await createTestDb(true);
});

describe("analytics on the demo dataset", () => {
  it("dashboard KPIs are consistent", async () => {
    const d = await dashboardStats(db, null);
    expect(d.activeMembers).toBeGreaterThan(30);
    expect(d.revenue30).toHaveLength(30);
    expect(d.dues).toBeGreaterThan(0);
    const [r] = rowsOf<{ due: string }>(await db.execute(sql`select sum(total - paid) as due from invoices where status in ('unpaid','partial')`));
    expect(d.dues).toBe(Number(r.due));
  });
  it("member list status counts add up and filters work", async () => {
    const all = await listMembers(db, { branchId: null, page: 1 });
    expect(all.total).toBe(84);
    expect(Object.values(all.byState).reduce((a, b) => a + b, 0)).toBe(84);
    const expired = await listMembers(db, { branchId: null, page: 1, state: "expired" });
    expect(expired.rows.every((r) => r.state === "expired")).toBe(true);
    const frozen = await listMembers(db, { branchId: null, page: 1, state: "frozen" });
    expect(frozen.total).toBe(1);
    const search = await listMembers(db, { branchId: null, page: 1, q: "FBC-0001" });
    expect(search.rows[0]?.code).toBe("FBC-0001");
    const injection = await listMembers(db, { branchId: null, page: 1, q: "'; drop table members; --" });
    expect(injection.total).toBe(0);
  });
  it("churn list is sorted with reasons; heatmap has 7x24 cells", async () => {
    const c = await churnList(db, null);
    expect(c.length).toBeGreaterThan(10);
    for (let i = 1; i < c.length; i++) expect(c[i - 1].risk.score).toBeGreaterThanOrEqual(c[i].risk.score);
    expect(c[0].risk.reasons.length).toBeGreaterThan(0);
    const h = await attendanceHeatmap(db, null);
    expect(h).toHaveLength(7);
    expect(h.every((r) => r.length === 24)).toBe(true);
  });
  it("report totals reconcile with payments", async () => {
    const r = await reportData(db, null, "2000-01-01", todayIST());
    const [p] = rowsOf<{ net: string }>(await db.execute(sql`select sum(case when kind='refund' then -amount else amount end) as net from payments`));
    expect(r.collected).toBe(Number(p.net));
    expect(r.gst.reduce((s, g) => s + g.cgst + g.sgst + g.taxable, 0)).toBe(r.gst.reduce((s, g) => s + g.total, 0));
  });
  it("ask-your-data works without AI for common questions", async () => {
    const st = await gymStats(db, null);
    expect(answerWithoutAi("How much did we collect this month?", st)).toMatch(/This month/);
    expect(answerWithoutAi("who is at risk of churn", st)).toMatch(/high risk/);
    expect(answerWithoutAi("when is the gym busiest", st)).toMatch(/Busiest/);
    expect(answerWithoutAi("what is the meaning of life", st)).toBeNull();
    expect(JSON.stringify(st)).not.toMatch(/9000\d{6}/); // no phone numbers in AI input
  });
  it("leads are scored and WhatsApp messages filled from templates", async () => {
    const leads = await leadsWithScores(db, null);
    expect(leads.length).toBe(46);
    const msg = await buildMessage(db, { template: "renewal", memberId: (await listMembers(db, { branchId: null, page: 1, q: "FBC-0001" })).rows[0].id }, { gym: DEFAULT_SETTINGS.gym, whatsapp: DEFAULT_SETTINGS.whatsapp });
    expect(msg?.text).toMatch(/FBC Arena/);
    expect(msg?.text).not.toMatch(/\{/);
  });
});
