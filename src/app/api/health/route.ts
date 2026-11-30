import { sql } from "drizzle-orm";
import { dbMode, getDb } from "@/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const t = performance.now();
  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, db: dbMode(), ms: Math.round(performance.now() - t), region: process.env.VERCEL_REGION ?? "local", build: process.env.GMS_BUILD ?? "" });
  } catch {
    return Response.json({ ok: false, db: dbMode() }, { status: 503 });
  }
}
