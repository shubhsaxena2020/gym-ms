/**
 * Runs during the Vercel build (package.json "vercel-build"). If a database is attached
 * (e.g. Supabase via Vercel Storage), applies migrations; seeds DEMO data only when SEED_DEMO=1
 * (the seed itself skips if any user exists). No database = demo mode, nothing to do.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import { appDbUrl, migrateDbUrl } from "../src/db/url";

async function run(url: string) {
  const client = postgres(url, { max: 1, prepare: false, connect_timeout: 15, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    console.log("db: migrations applied");
    if (process.env.SEED_DEMO === "1") {
      const { seed } = await import("../src/db/seed");
      const r = await seed(drizzle(client, { schema }) as never);
      console.log("db: demo seed", r.skipped ? "skipped (users exist)" : "inserted");
    }
  } finally {
    await client.end({ timeout: 2 });
  }
}

async function main() {
  const direct = migrateDbUrl();
  if (!direct) return console.log("db: no database configured — demo mode, skipping migrations");
  try {
    await run(direct);
  } catch (e) {
    const pooled = appDbUrl();
    if (!pooled || pooled === direct) throw e;
    console.log("db: direct connection failed, retrying via the pooled URL:", (e as Error).name);
    await run(pooled);
  }
}
main().catch((e) => {
  console.error("db: migration failed:", (e as Error).message?.replace(/postgres(ql)?:\/\/[^\s]+/g, "postgres://***"));
  process.exit(1);
});
