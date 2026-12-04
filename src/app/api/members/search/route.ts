import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { withReadRetry } from "@/db/retry";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { searchMembers } from "@/server/members";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const u = await getUser();
  if (!u || !can(u.role, "members.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!rateLimit(`search:${u.id}`, 120, 60_000).ok) return NextResponse.json({ error: "slow down" }, { status: 429 });
  const q = req.nextUrl.searchParams.get("q") ?? "";
  const rows = await withReadRetry(async () => searchMembers(await getDb(), q));
  return NextResponse.json({ results: rows.map((r) => ({ id: r.id, name: r.name, code: r.code, phone: r.phone })) });
}
