import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb, rowsOf } from "@/db";

describe("demo seed", () => {
  it("seeds a consistent demo database", async () => {
    const t = Date.now();
    const db = await createTestDb(true);
    console.log("seed ms", Date.now() - t);
    const [r] = rowsOf<Record<string, unknown>>(
      await db.execute(sql`select (select count(*) from members) m, (select count(*) from invoices) i, (select count(*) from payments) p, (select count(*) from check_ins) c, (select count(*) from class_sessions) cs, (select count(*) from leads) l`),
    );
    console.log(r);
    expect(Number(r.m)).toBe(84);
    // Invoice totals equal the sum of their lines; paid never exceeds total.
    const bad = rowsOf(await db.execute(sql`select i.id from invoices i join invoice_items it on it.invoice_id = i.id group by i.id having sum(it.total) <> max(i.total) or max(i.paid) > max(i.total)`));
    expect(bad.length).toBe(0);
    const dupNumbers = rowsOf(await db.execute(sql`select number from invoices group by number having count(*) > 1`));
    expect(dupNumbers.length).toBe(0);
  });
  it("is deterministic across instances (same ids on every demo server)", async () => {
    const [a, b] = await Promise.all([createTestDb(true), createTestDb(true)]);
    const ids = async (db: Awaited<ReturnType<typeof createTestDb>>) =>
      rowsOf<{ k: string }>(await db.execute(sql`select string_agg(id::text, ',' order by id) as k from (select id from users union all select id from members union all select id from invoices union all select id from leads union all select id from class_sessions union all select id from plans) x`))[0].k;
    expect(await ids(a)).toBe(await ids(b));
  });
});
