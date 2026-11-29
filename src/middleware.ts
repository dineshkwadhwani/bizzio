import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { decideAccess, isPublicPath } from "@/lib/route-access";

export async function middleware(request: NextRequest) {
  // Always refresh the session cookie, including on public routes.
  const { response, user, supabase } = await updateSession(request);
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) return response;

  const { data: profile } = user
    ? await supabase.from("users").select("role, status").eq("id", user.id).maybeSingle()
    : { data: null };

  const decision = decideAccess({ pathname, signedIn: Boolean(user), profile });
  if (decision.action === "allow") return response;

  const blocked = decision.action === "redirect"
    ? NextResponse.redirect(new URL(decision.location, request.url))
    : NextResponse.json({ error: decision.error }, { status: decision.status });
  // Keep any refreshed session cookies on the blocking response too.
  response.cookies.getAll().forEach((cookie) => blocked.cookies.set(cookie));
  return blocked;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"
  ]
};
