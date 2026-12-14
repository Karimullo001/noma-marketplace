import { type NextRequest, NextResponse } from "next/server";
import { createServerClient, parseCookieHeader, type CookieOptions } from "@supabase/ssr";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isAdminEmail } from "@/lib/config";
import { getLoginDestination, getLoginUrl } from "@/lib/auth/login-return";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const next = getLoginDestination(requestUrl.searchParams.get("next"));
  const nextPath = next.split(/[?#]/)[0];
  const isSellerDestination = nextPath === "/sotuvchi" || nextPath.startsWith("/sotuvchi/");
  const isAdminDestination = nextPath === "/admin" || nextPath.startsWith("/admin/");
  const errorParam = requestUrl.searchParams.get("error");

  // Determine authoritative public origin (respects Vercel reverse proxy)
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
  const publicOrigin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : process.env.NEXT_PUBLIC_SITE_URL || requestUrl.origin;

  const isProduction = process.env.NODE_ENV === "production";

  if (errorParam) return NextResponse.redirect(getLoginUrl(publicOrigin, next, "oauth_denied"));
  if (!code) return NextResponse.redirect(getLoginUrl(publicOrigin, next, "missing_code"));

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.redirect(getLoginUrl(publicOrigin, next, "supabase_not_configured"));
  }

  const redirectTarget = new URL(next, publicOrigin);

  // Initialize redirect response FIRST so cookies are explicitly bound to its Set-Cookie header
  const response = NextResponse.redirect(redirectTarget);

  // Create Supabase SSR client directly bound to the outgoing response cookies
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        const rawCookieHeader = request.headers.get("cookie") ?? "";
        if (rawCookieHeader) {
          return parseCookieHeader(rawCookieHeader);
        }
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, {
            ...options,
            path: options?.path ?? "/",
            sameSite: options?.sameSite ?? "lax",
            secure: isProduction,
          });
        });
      },
    },
  });

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data?.user) {
    const errorMsg = error?.message || "Unknown exchange error";
    const errorStatus = error?.status || 400;
    console.error(`[Auth Callback] exchangeCodeForSession failed (${errorStatus}): ${errorMsg}`);

    let errCode = "exchange_failed";
    const lower = errorMsg.toLowerCase();
    if (lower.includes("verifier") || lower.includes("pkce")) {
      errCode = "pkce_verifier_missing";
    } else if (lower.includes("expired") || lower.includes("invalid_grant")) {
      errCode = "code_expired";
    }

    return NextResponse.redirect(getLoginUrl(publicOrigin, next, errCode));
  }

  const user = data.user;

  const adminClient = createAdminSupabaseClient();

  // 1. Sync admin role exclusively from ADMIN_EMAILS server-side env var
  if (adminClient && user.email && isAdminEmail(user.email)) {
    try {
      await adminClient
        .from("profiles")
        .upsert({
          id: user.id,
          email: user.email,
          full_name: user.user_metadata?.full_name || user.user_metadata?.name || "NOMA Admin",
          avatar_url: user.user_metadata?.avatar_url || null,
          role: "admin",
        });

      if (isAdminDestination) {
        const adminRedirect = NextResponse.redirect(new URL("/admin", publicOrigin));
        response.cookies.getAll().forEach((c) => adminRedirect.cookies.set(c.name, c.value, c));
        return adminRedirect;
      }
    } catch (adminErr) {
      console.error("[Auth Callback] Failed to upsert admin profile:", adminErr);
    }
  }

  // 2. If user signed in via /admin/kirish but is not in ADMIN_EMAILS, reject admin cabinet
  if (isAdminDestination && !isAdminEmail(user.email)) {
    await supabase.auth.signOut();
    const notAdminUrl = new URL("/admin/kirish", publicOrigin);
    notAdminUrl.searchParams.set("error", "not_admin");
    return NextResponse.redirect(notAdminUrl);
  }

  if (isSellerDestination && nextPath !== "/sotuvchi/ariza" && nextPath !== "/sotuvchi/tasdiqlash") {
    const { data: profile } = await supabase.from("profiles").select("role")
      .eq("id", user.id).maybeSingle();

    if (profile?.role !== "seller" && profile?.role !== "admin") {
      const applicationResponse = NextResponse.redirect(new URL("/sotuvchi/ariza", publicOrigin));
      response.cookies.getAll().forEach((cookie) => applicationResponse.cookies.set(cookie.name, cookie.value, cookie));
      return applicationResponse;
    }
  }

  return response;
}
