import { NextResponse, type NextRequest } from "next/server";
import { isNomaDemo } from "@/lib/demo/preview-env";
import { updateSessionAndGuardRoutes } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  if (isNomaDemo()) {
    if (request.method !== "GET" && request.method !== "HEAD") return new NextResponse(null, { status: 405 });
    const path = request.nextUrl.pathname;
    if (path === "/" || path === "/xaridor" || path === "/xaridor/katalog") {
      const to = request.nextUrl.clone();
      to.pathname = "/xaridor/demo";
      return NextResponse.redirect(to);
    }
    if (path === "/xaridor/demo") return NextResponse.next();
    // This dedicated preview reads no live data and cannot create users, orders or payments.
    if (path.startsWith("/api") || path.startsWith("/xaridor/") || path.startsWith("/sotuvchi") || path.startsWith("/admin") || path.startsWith("/auth")) {
      return new NextResponse(null, { status: 404 });
    }
    return NextResponse.next();
  }

  return updateSessionAndGuardRoutes(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
