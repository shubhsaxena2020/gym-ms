import { createTestDb, type DB } from "@/db";
import * as s from "@/db/schema";
import { DEFAULT_SETTINGS } from "@/lib/settings";

export const billing = DEFAULT_SETTINGS.billing;

/** Fresh empty database with one branch, an owner, a trainer and a few plans. */
export async function fixture(dbIn?: DB) {
  const db = dbIn ?? (await createTestDb(false));
  const [branch] = await db.insert(s.branches).values({ name: "Test branch", capacity: 50 }).returning();
  const [owner, trainer, trainer2] = await db
    .insert(s.users)
    .values([
      { name: "Owner", email: `owner-${crypto.randomUUID()}@t.test`, passwordHash: "x", role: "owner" },
      { name: "Trainer", email: `trainer-${crypto.randomUUID()}@t.test`, passwordHash: "x", role: "trainer", commissionPct: 50 },
      { name: "Trainer 2", email: `trainer2-${crypto.randomUUID()}@t.test`, passwordHash: "x", role: "trainer", commissionPct: 40 },
    ])
    .returning();
  const plans = await db
    .insert(s.plans)
    .values([
      { name: "Monthly", months: 1, price: 150000, registrationFee: 30000 },
      { name: "Half-Yearly", months: 6, bonusMonths: 1, price: 750000, freezeDays: 15, freezeCount: 1, transferable: true },
      { name: "Yearly", months: 12, bonusMonths: 2, price: 1299900, freezeDays: 30, freezeCount: 2, transferable: true },
      { name: "PT 12", category: "pt", days: 30, price: 1200000, sessions: 12 },
    ])
    .returning();
  const plan = (n: string) => plans.find((p) => p.name === n)!;
  let n = 0;
  const member = async (name = "Test Member") => {
    n++;
    const [m] = await db
      .insert(s.members)
      .values({ code: `T-${crypto.randomUUID().slice(0, 8)}`, name, phone: `9${String(100000000 + Math.floor(Math.random() * 899999999)).slice(0, 9)}`, joinedOn: "2026-01-01", branchId: branch.id })
      .returning();
    return m;
  };
  return { db, branch, owner, trainer, trainer2, plan, member, n };
}
