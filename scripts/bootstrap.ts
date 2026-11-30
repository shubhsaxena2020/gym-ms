/**
 * Clean start for real use (no demo data): default settings, one branch and the owner login.
 *   OWNER_NAME="..." OWNER_EMAIL="..." OWNER_PHONE="98xxxxxxxx" OWNER_PASSWORD="..." BRANCH_NAME="Main" \
 *   DATABASE_URL=postgres://... npx tsx scripts/bootstrap.ts
 * Refuses to run if any user already exists. The password is read from the environment and never printed.
 */
import bcrypt from "bcryptjs";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as s from "../src/db/schema";
import { migrateDbUrl } from "../src/db/url";
import { DEFAULT_SETTINGS, type SettingKey } from "../src/lib/settings";
import { normalizePhone } from "../src/lib/phone";

async function main() {
  const url = migrateDbUrl();
  const { OWNER_NAME, OWNER_EMAIL, OWNER_PHONE, OWNER_PASSWORD, BRANCH_NAME } = process.env;
  if (!url) throw new Error("Set DATABASE_URL (or POSTGRES_URL_NON_POOLING)");
  if (!OWNER_NAME || !OWNER_EMAIL || !OWNER_PASSWORD || OWNER_PASSWORD.length < 10) throw new Error("Set OWNER_NAME, OWNER_EMAIL and OWNER_PASSWORD (10+ characters)");
  const phone = normalizePhone(OWNER_PHONE ?? "");
  if (!phone) throw new Error("Set OWNER_PHONE to a valid 10-digit mobile number");
  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client, { schema: s });
  const existing = await db.select({ id: s.users.id }).from(s.users).limit(1);
  if (existing.length) throw new Error("Users already exist — bootstrap only runs on an empty database.");
  await db.insert(s.settings).values((Object.keys(DEFAULT_SETTINGS) as SettingKey[]).map((key) => ({ key, value: DEFAULT_SETTINGS[key] }))).onConflictDoNothing();
  await db.insert(s.branches).values({ name: BRANCH_NAME || "Main branch" });
  await db.insert(s.users).values({ name: OWNER_NAME, email: OWNER_EMAIL.toLowerCase(), phone, passwordHash: await bcrypt.hash(OWNER_PASSWORD, 10), role: "owner" });
  await client.end();
  console.log("Bootstrap done: settings, 1 branch and the owner login created. Sign in and review Settings (plans, GST, branding).");
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
