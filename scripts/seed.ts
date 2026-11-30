/** Seeds DEMO data into the Postgres database in DATABASE_URL (idempotent: skips if users exist). */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { migrateDbUrl } from "../src/db/url";
import * as schema from "../src/db/schema";
import { seed } from "../src/db/seed";

async function main() {
  const url = migrateDbUrl();
  if (!url) throw new Error("Set MIGRATE_DATABASE_URL, POSTGRES_URL_NON_POOLING or DATABASE_URL");
  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client, { schema });
  const res = await seed(db);
  await client.end();
  console.log(res);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
