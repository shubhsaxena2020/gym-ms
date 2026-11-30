/**
 * Real-Postgres concurrency checks (separate connections, true parallelism) — PGlite runs one
 * query at a time, so races only show up here. Runs when TEST_DATABASE_URL is set (CI service
 * container, or a local Docker Postgres). The database is wiped and migrated first.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { DB } from "@/db";
import { migrations } from "@/db/migrations.generated";
import { addDays, todayIST } from "@/lib/time";
import { checkIn } from "@/server/attendance";
import { bookClass } from "@/server/classes";
import { completePtSession } from "@/server/pt";
import { createSale, nextInvoiceNumber, recordPayment } from "@/server/billing";
import { billing, fixture } from "./helpers";

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d("real Postgres concurrency", () => {
  let client: ReturnType<typeof postgres>;
  let f: Awaited<ReturnType<typeof fixture>>;
  beforeAll(async () => {
    client = postgres(url!, { max: 20, prepare: false, onnotice: () => {} });
    await client.unsafe("drop schema if exists public cascade; create schema public;");
    for (const m of migrations) for (const st of m.statements) await client.unsafe(st);
    f = await fixture(drizzle(client, { schema }) as unknown as DB);
  });
  afterAll(async () => {
    await client?.end();
  });

  it("RLS is enabled on every table (Supabase REST API cannot read data)", async () => {
    const rows = await client`select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`;
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
  });

  it("40 parallel invoice numbers are unique and gap-free", async () => {
    const nums = await Promise.all(Array.from({ length: 40 }, () => f.db.transaction((tx) => nextInvoiceNumber(tx, "PG", todayIST()))));
    expect(new Set(nums).size).toBe(40);
    const seq = nums.map((n) => Number(n.split("/")[2])).sort((a, b) => a - b);
    expect(seq[0]).toBe(1);
    expect(seq[39]).toBe(40);
  });

  it("20 parallel check-ins for one member produce exactly one row", async () => {
    const m = await f.member();
    await createSale(f.db, { memberId: m.id, branchId: f.branch.id, userId: f.owner.id, items: [{ planId: f.plan("Monthly").id, discount: 0 }], includeRegistration: false, discountReason: "", notes: "", payment: null, maxDiscountPct: null }, billing);
    const res = await Promise.all(Array.from({ length: 20 }, () => checkIn(f.db, { memberId: m.id, branchId: f.branch.id, method: "qr", byUser: null, block: true, grace: 0 })));
    expect(res.filter((r) => r.status === "ok")).toHaveLength(1);
    const rows = await f.db.select().from(schema.checkIns).where(eq(schema.checkIns.memberId, m.id));
    expect(rows).toHaveLength(1);
  });

  it("last class seat cannot be double-booked", async () => {
    const [ct] = await f.db.insert(schema.classTypes).values({ name: "Spin", capacity: 2 }).returning();
    const date = addDays(todayIST(), 1);
    const [sess] = await f.db.insert(schema.classSessions).values({ classTypeId: ct.id, date, startTime: "07:00", startsAt: new Date(`${date}T07:00:00+05:30`), capacity: 2 }).returning();
    const ms = await Promise.all(Array.from({ length: 10 }, (_, i) => f.member(`S${i}`)));
    const res = await Promise.all(ms.map((m) => bookClass(f.db, { sessionId: sess.id, memberId: m.id, requireMembership: false, windowDays: 7 })));
    expect(res.filter((r) => r.status === "booked")).toHaveLength(2);
  });

  it("parallel payments never exceed the invoice total", async () => {
    const m = await f.member();
    const r = await createSale(f.db, { memberId: m.id, branchId: f.branch.id, userId: f.owner.id, items: [{ planId: f.plan("Monthly").id, discount: 0 }], includeRegistration: false, discountReason: "", notes: "", payment: null, maxDiscountPct: null }, billing);
    const res = await Promise.allSettled(Array.from({ length: 6 }, () => recordPayment(f.db, { invoiceId: r.invoice.id, amount: 50000, mode: "cash", reference: "", note: "", userId: f.owner.id }, billing)));
    expect(res.filter((x) => x.status === "fulfilled")).toHaveLength(3);
    const [inv] = await f.db.select().from(schema.invoices).where(eq(schema.invoices.id, r.invoice.id));
    expect(inv.paid).toBe(150000);
  });

  it("parallel PT completions stop at the package size", async () => {
    const m = await f.member();
    const r = await createSale(f.db, { memberId: m.id, branchId: f.branch.id, userId: f.owner.id, items: [{ planId: f.plan("PT 12").id, discount: 0, trainerId: f.trainer.id }], includeRegistration: false, discountReason: "", notes: "", payment: null, maxDiscountPct: null, trainerCommission: async () => 50 }, billing);
    const res = await Promise.allSettled(Array.from({ length: 20 }, () => completePtSession(f.db, { membershipId: r.memberships[0].id, notes: "", actor: { id: f.trainer.id, role: "trainer" } })));
    expect(res.filter((x) => x.status === "fulfilled")).toHaveLength(12);
  });
});
