/** Applies drizzle/ migrations to the Postgres database in DATABASE_URL. */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { migrateDbUrl } from "../src/db/url";

async function main() {
  const url = migrateDbUrl();
  if (!url) throw new Error("Set MIGRATE_DATABASE_URL, POSTGRES_URL_NON_POOLING or DATABASE_URL");
  const client = postgres(url, { max: 1, prepare: false });
  await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  await client.end();
  console.log("migrations applied");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
