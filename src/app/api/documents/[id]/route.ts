import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { memberDocuments } from "@/db/schema";
import { audit } from "@/lib/audit";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const u = await getUser();
  const { id } = await ctx.params;
  if (!u || !/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const db = await getDb();
  const [d] = await db.select().from(memberDocuments).where(eq(memberDocuments.id, id)).limit(1);
  // Staff with member access, or the member viewing their own document.
  if (!d || !(can(u.role, "members.view") || (u.role === "member" && u.memberId === d.memberId))) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (d.kind === "medical" && u.role !== "member" && !can(u.role, "members.medical")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await audit(db, { userId: u.id, userName: u.name, action: "member.document_view", entity: "member", entityId: d.memberId });
  return new NextResponse(Buffer.from(d.data, "base64"), {
    headers: {
      "Content-Type": d.mime,
      "Content-Disposition": `inline; filename="${d.name.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
