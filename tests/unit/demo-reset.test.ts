import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestDb, rowsOf, type DB } from "@/db";
import * as s from "@/db/schema";
import { applyDemoPlan, buildDemoPlan, demoProblems, targetFingerprint } from "@/db/demo-reset";
import { addDays, istDate, istInstant } from "@/lib/time";
import { dashboardStats } from "@/server/stats";

const one = async (db: DB, q: ReturnType<typeof sql>) => Number(rowsOf<{ n: unknown }>(await db.execute(q))[0].n);

describe("demo reset", () => {
  it("refuses a database that is not the demo", async () => {
    const db = await createTestDb();
    expect(await demoProblems(db)).toEqual([]);
    await db.update(s.users).set({ email: "boss@realgym.in" }).where(eq(s.users.email, "owner@fbc.demo"));
    expect(await demoProblems(db)).toHaveLength(2);
    const before = await one(db, sql`select count(*) as n from invoices`);
    await expect(async () => applyDemoPlan(db, await buildDemoPlan(db))).rejects.toThrow();
    expect(await one(db, sql`select count(*) as n from invoices`)).toBe(before);
  }, 120_000);

  it("fills today on any later day, keeps the logins and can run twice", async () => {
    const db = await createTestDb();
    const logins = () => db.select().from(s.users).orderBy(s.users.id);
    const before = await logins();
    for (const [date, time] of [["2027-03-07", "20:30"], ["2027-06-01", "10:00"]]) {
      const now = istInstant(date, time);
      await applyDemoPlan(db, await buildDemoPlan(db, now));
      const d = await dashboardStats(db, null, date);
      expect(d.checkinsToday).toBeGreaterThan(20);
      expect(d.collectedToday).toBeGreaterThan(0);
      expect(d.newMembersMonth).toBeGreaterThan(0);
      expect(d.renewals.length).toBeGreaterThanOrEqual(8);
      expect(d.duesCount).toBeGreaterThan(0);
      expect(d.birthdays.length).toBeGreaterThanOrEqual(2);
      expect(d.followUpsDue).toBeLessThan(15);
      expect(await one(db, sql`select count(*) as n from class_sessions where date = ${date}`)).toBeGreaterThan(0);
      expect(await one(db, sql`select count(distinct mode) as n from payments where date = ${date} and mode in ('cash','upi')`)).toBe(2);
      expect(await one(db, sql`select count(*) as n from check_ins where at > ${now.toISOString()}`)).toBe(0);
      expect(await one(db, sql`select count(*) as n from payments where created_at > ${now.toISOString()}`)).toBe(0);
      expect(await one(db, sql`select count(*) as n from payments where date > ${date}`)).toBe(0);
      expect(istDate(now)).toBe(date);
      expect(await one(db, sql`select count(*) as n from check_ins where date < ${addDays(date, -80)}`)).toBeGreaterThan(0);
    }
    expect(await logins()).toEqual(before);
  }, 180_000);

  it("keeps records on their IST day just after midnight, with nothing in the future", async () => {
    const db = await createTestDb();
    const now = istInstant("2027-03-07", "00:05");
    const plan = await buildDemoPlan(db, now);
    const rows = <T>(table: unknown) => plan.inserts.find(([t]) => t === table)![1] as T[];
    const dated = [s.invoices, s.payments].flatMap((t) => rows<{ date: string; createdAt: Date }>(t));
    expect(dated.filter((r) => r.date === "2027-03-07").length).toBeGreaterThan(0);
    expect(dated.filter((r) => istDate(r.createdAt) !== r.date)).toEqual([]);
    expect([...dated, ...rows<{ createdAt: Date }>(s.classBookings)].filter((r) => r.createdAt > now)).toEqual([]);
  }, 120_000);

  it("fingerprints a target without the password", () => {
    const a = targetFingerprint("postgres://tenant-a:one@db.example.com/postgres");
    expect(a).toBe(targetFingerprint("postgres://tenant-a:two@db.example.com/postgres"));
    expect(a).not.toBe(targetFingerprint("postgres://tenant-b:one@db.example.com/postgres"));
    expect(a).not.toContain("one");
  });
});
