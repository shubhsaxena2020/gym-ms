import QRCode from "qrcode";
import { NextResponse, type NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { kioskToken, verifyDisplayKey } from "@/server/attendance";

export const dynamic = "force-dynamic";

/** Current rotating entrance QR (SVG) for a branch: signed-in staff, or the branch display key. */
export async function GET(req: NextRequest) {
  const b = req.nextUrl.searchParams.get("b") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(b)) return NextResponse.json({ error: "bad branch" }, { status: 400 });
  const k = req.nextUrl.searchParams.get("k");
  if (!(k && verifyDisplayKey(b, k))) {
    const u = await getUser();
    if (!u || !can(u.role, "attendance.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const { token, expiresInMs } = kioskToken(b);
  const origin = process.env.PUBLIC_URL || req.nextUrl.origin;
  const url = `${origin}/m/checkin?b=${b}&t=${token}`;
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#09090b", light: "#ffffff" } });
  return NextResponse.json({ svg, url, expiresInMs }, { headers: { "Cache-Control": "no-store" } });
}
