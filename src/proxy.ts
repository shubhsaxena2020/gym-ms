import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate only (cookie present). Real authorisation runs server-side in every page,
 * route handler and server action (requirePage / requireMember / requirePerm).
 */
export function proxy(req: NextRequest) {
  if (!req.cookies.has("gms_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|enquire|forbidden|display|api/kiosk|api/public|api/health|_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|robots.txt).*)"],
};
