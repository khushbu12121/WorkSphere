import { NextResponse, type NextRequest } from "next/server";

const APP_PREFIXES = ["/dashboard", "/projects", "/tasks", "/workflows", "/notifications", "/analytics", "/audit", "/team", "/settings", "/admin"];

/**
 * Edge guard: unauthenticated visitors are redirected to /login before any app page renders.
 * The `ws_session` cookie is only a presence hint — the API still authorizes every request.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSession = req.cookies.get("ws_session")?.value === "1";
  if (APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/")) && !hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  if ((pathname === "/login" || pathname === "/register") && hasSession) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next|api|favicon.ico|.*\\..*).*)"] };
