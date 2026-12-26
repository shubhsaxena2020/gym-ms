/**
 * Re-dates the DEMO database (see src/db/demo-reset.ts). Run it on the day of a demo.
 *
 *   DEMO_DATABASE_URL=postgres://... npm run demo:reset                      # dry run: prints the plan, changes nothing
 *   DEMO_DATABASE_URL=postgres://... npm run demo:reset -- --apply --confirm=<target printed by the dry run>
 *
 * It reads only DEMO_DATABASE_URL, never DATABASE_URL, so an app environment cannot be picked up by accident.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import { cleanDbUrl } from "../src/db/url";
import { applyDemoPlan, buildDemoPlan, demoProblems, describeDemoPlan, targetFingerprint } from "../src/db/demo-reset";

async function main() {
  const raw = process.env.DEMO_DATABASE_URL;
  if (!raw) throw new Error("Set DEMO_DATABASE_URL to the demo database's connection string.");
  const url = cleanDbUrl(raw);
  const target = targetFingerprint(url);
  const apply = process.argv.includes("--apply");
  const confirmed = process.argv.find((a) => a.startsWith("--confirm="))?.slice("--confirm=".length);
  const client = postgres(url, { max: 1, prepare: false, connect_timeout: 15, onnotice: () => {} });
  try {
    const db = drizzle(client, { schema });
    console.log(`Target: ${target}`);
    const problems = await demoProblems(db);
    if (problems.length) throw new Error(`Refusing: this does not look like the demo database (${problems.join("; ")}).`);
    const plan = await buildDemoPlan(db);
    console.log(`Demo day: ${plan.today} (IST)\n`);
    console.table(await describeDemoPlan(db, plan));
    console.log(`Today's view after applying: ${plan.todayCheckIns} check-ins, ${plan.todayPayments} payments. Check-ins stop at the current time, so run it close to the demo (evening slots need an evening run).`);
    console.log(`Kept as they are: users, user_sessions, branches, settings, plans.`);
    console.log(`Members with a login (updated in place, same id, code, name and phone): ${plan.keptMembers.length}`);
    if (plan.handAdded) console.log(`WARNING: ${plan.handAdded} member(s) to be deleted were added by hand (their phone is not a demo number).`);
    if (!apply) return console.log(`\nDry run, nothing changed. To apply: --apply --confirm=${target}`);
    if (confirmed !== target) throw new Error(`Refusing: --confirm must be exactly ${target}`);
    await applyDemoPlan(db, plan);
    console.log("\nDone. Everything above was applied in one transaction.");
  } finally {
    await client.end({ timeout: 2 });
  }
}
main().catch((e) => {
  // A failed query carries the whole statement and its values; the database's own reason is in `cause`.
  const err = e as Error & { cause?: Error };
  console.error((err.cause?.message ?? (err.message || String(e))).slice(0, 2000).replace(/postgres(ql)?:\/\/\S+/g, "postgres://***"));
  process.exit(1);
});
