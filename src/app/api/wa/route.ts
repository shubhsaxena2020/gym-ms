import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { messageLog } from "@/db/schema";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { waLink } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { buildMessage, TEMPLATE_KEYS, type TemplateKey } from "@/server/whatsapp";

export const dynamic = "force-dynamic";

/**
 * Opens WhatsApp click-to-chat (free, no API): fills the gym's template server-side, logs the
 * send, then redirects to wa.me. Staff can also pass a reviewed draft in `text`.
 */
export async function GET(req: NextRequest) {
  const u = await getUser();
  if (!u || !can(u.role, "messages.send")) return NextResponse.redirect(new URL("/forbidden", req.url));
  const sp = req.nextUrl.searchParams;
  const template = (sp.get("template") ?? "") as TemplateKey;
  const memberId = sp.get("member") ?? undefined;
  const leadId = sp.get("lead") ?? undefined;
  const uuid = /^[0-9a-f-]{36}$/;
  if (!TEMPLATE_KEYS.includes(template) || (memberId && !uuid.test(memberId)) || (leadId && !uuid.test(leadId)) || (!memberId && !leadId)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const db = await getDb();
  const cfg = await getSettings(db, ["gym", "whatsapp"]);
  const msg = await buildMessage(db, { template, memberId, leadId }, cfg);
  if (!msg) return NextResponse.json({ error: "not found" }, { status: 404 });
  const custom = sp.get("text");
  const text = custom && custom.trim() ? custom.slice(0, 1000) : msg.text;
  await db.insert(messageLog).values({ memberId: memberId ?? null, leadId: leadId ?? null, template: custom ? `${template}:custom` : template, byUser: u.id });
  return NextResponse.redirect(waLink(msg.phone, text));
}
