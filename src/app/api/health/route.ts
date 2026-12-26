import { sql } from "drizzle-orm";
import { dbMode, getDb } from "@/db";
import { appDbUrl } from "@/db/url";
import { dbErrorKind, withReadRetry } from "@/db/retry";

export const dynamic = "force-dynamic";

export async function GET() {
  const t = performance.now();
  try {
    await withReadRetry(async () => {
      const db = await getDb();
      await db.execute(sql`select 1`);
    });
    // No URL means the in-memory demo database, which is local by definition.
    const url = appDbUrl();
    return Response.json({ ok: true, db: dbMode(), ms: Math.round(performance.now() - t), region: process.env.VERCEL_REGION ?? "local", build: process.env.GMS_BUILD ?? "", dbLocal: !url || /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url) });
  } catch (e) {
    return Response.json({ ok: false, db: dbMode(), error: dbErrorKind(e) }, { status: 503 });
  }
}
