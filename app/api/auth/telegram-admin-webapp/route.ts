import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { TELEGRAM_CONFIG, isAdminChatId } from "@/lib/telegram/config";
import { isAdminEmail } from "@/lib/config";
import { validateTelegramWebAppData } from "@/lib/telegram/crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { initData } = body;

    if (!initData) {
      return NextResponse.json({ ok: false, error: "initData mavjud emas" }, { status: 400 });
    }

    const validation = validateTelegramWebAppData(initData, TELEGRAM_CONFIG.adminBotToken, 300);

    if (!validation.valid || !validation.user) {
      return NextResponse.json(
        { ok: false, error: validation.error || "Telegram imzosi noto'g'ri" },
        { status: 401 }
      );
    }

    const tgUser = validation.user;

    // Strict Admin Chat ID Guard
    if (!isAdminChatId(tgUser.id)) {
      return NextResponse.json(
        { ok: false, error: "Sizda Administrator ruxsati yo'q." },
        { status: 403 }
      );
    }

    const admin = createAdminSupabaseClient();
    if (!admin) {
      return NextResponse.json({ ok: false, error: "Supabase ulanmagan" }, { status: 500 });
    }

    const telegramId = String(tgUser.id);
    let emailMap: Record<string, unknown> = {};
    try {
      const rawEmailMap = process.env.ADMIN_TELEGRAM_EMAIL_MAP;
      if (rawEmailMap) {
        const parsedMap: unknown = JSON.parse(rawEmailMap);
        if (parsedMap && typeof parsedMap === "object" && !Array.isArray(parsedMap)) {
          emailMap = parsedMap as Record<string, unknown>;
        }
      }
    } catch {
      console.error("[Telegram Admin WebApp Auth] ADMIN_TELEGRAM_EMAIL_MAP is invalid JSON");
      return NextResponse.json({ ok: false, error: "Admin ID sozlamasi noto'g'ri" }, { status: 503 });
    }

    const mappedEmail = emailMap[telegramId];
    if (typeof mappedEmail !== "string" || !mappedEmail.trim() || !isAdminEmail(mappedEmail)) {
      return NextResponse.json(
        { ok: false, error: "Ushbu Telegram ID uchun ruxsat berilgan admin email bog'lanmagan" },
        { status: 403 }
      );
    }

    const { data: adminProfile, error: profileError } = await admin
      .from("profiles")
      .select("id, email, full_name")
      .eq("email", mappedEmail.trim().toLowerCase())
      .eq("role", "admin")
      .maybeSingle();

    if (profileError) {
      console.error("[Telegram Admin WebApp Auth] Profile lookup failed:", profileError);
      return NextResponse.json({ ok: false, error: "Admin profili tekshirilmadi" }, { status: 503 });
    }

    if (!adminProfile?.email || !isAdminEmail(adminProfile.email)) {
      return NextResponse.json(
        { ok: false, error: "Ruxsat etilgan admin profili topilmadi" },
        { status: 403 }
      );
    }

    const { data: existingAdmin, error: adminLookupError } = await admin
      .from("admin_users")
      .select("telegram_id, profile_id, role, is_active, totp_enabled, totp_secret_encrypted, totp_key_version")
      .eq("telegram_id", telegramId)
      .maybeSingle();

    if (adminLookupError) {
      console.error("[Telegram Admin WebApp Auth] Admin lookup failed:", adminLookupError);
      return NextResponse.json({ ok: false, error: "Admin yozuvi tekshirilmadi" }, { status: 503 });
    }

    let adminIdentity = existingAdmin;
    if (!adminIdentity) {
      const { error: provisionError } = await admin.from("admin_users").insert({
        telegram_id: telegramId,
        profile_id: adminProfile.id,
        role: "superadmin",
        is_active: true,
        totp_enabled: false,
        added_by: "allowlist-bootstrap",
      });

      if (provisionError && provisionError.code !== "23505") {
        console.error("[Telegram Admin WebApp Auth] Admin bootstrap failed:", provisionError);
        return NextResponse.json({ ok: false, error: "Admin yozuvini yaratib bo'lmadi" }, { status: 503 });
      }

      const { data: provisionedAdmin, error: provisionedLookupError } = await admin
        .from("admin_users")
        .select("telegram_id, profile_id, role, is_active, totp_enabled, totp_secret_encrypted, totp_key_version")
        .eq("telegram_id", telegramId)
        .maybeSingle();

      if (provisionedLookupError) {
        console.error("[Telegram Admin WebApp Auth] Provisioned admin lookup failed:", provisionedLookupError);
        return NextResponse.json({ ok: false, error: "Admin yozuvi tekshirilmadi" }, { status: 503 });
      }
      adminIdentity = provisionedAdmin;
    } else if (!adminIdentity.profile_id) {
      const { error: linkProfileError } = await admin
        .from("admin_users")
        .update({ profile_id: adminProfile.id, updated_at: new Date().toISOString() })
        .eq("telegram_id", telegramId)
        .is("profile_id", null);

      if (linkProfileError) {
        console.error("[Telegram Admin WebApp Auth] Profile mapping failed:", linkProfileError);
        return NextResponse.json({ ok: false, error: "Admin profilini bog'lab bo'lmadi" }, { status: 503 });
      }
      adminIdentity = { ...adminIdentity, profile_id: adminProfile.id };
    }

    if (
      !adminIdentity ||
      !adminIdentity.is_active ||
      !["superadmin", "moderator"].includes(adminIdentity.role) ||
      adminIdentity.profile_id !== adminProfile.id
    ) {
      return NextResponse.json({ ok: false, error: "Faol administrator yozuvi topilmadi" }, { status: 403 });
    }

    if (
      !adminIdentity.totp_enabled ||
      !adminIdentity.totp_secret_encrypted ||
      !adminIdentity.totp_key_version
    ) {
      return NextResponse.json(
        { ok: false, error: "Admin botda /2fa_sozlash buyrug'ini bering, so'ng /tasdiq KOD orqali 2FA ni yoqing." },
        { status: 403 }
      );
    }

    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: adminProfile.email,
    });

    if (linkErr || !linkData?.properties?.hashed_token) {
      return NextResponse.json({ ok: false, error: "Sessiya yaratilmadi" }, { status: 500 });
    }

    const cookieStore = cookies();
    const isProduction = process.env.NODE_ENV === "production";
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, {
                ...options,
                path: options?.path ?? "/",
                sameSite: options?.sameSite ?? "lax",
                secure: isProduction,
              })
            );
          },
        },
      }
    );

    const { error: verifyErr } = await supabase.auth.verifyOtp({
      token_hash: linkData.properties.hashed_token,
      type: "magiclink",
    });

    if (verifyErr) {
      return NextResponse.json({ ok: false, error: verifyErr.message }, { status: 401 });
    }

    return NextResponse.json({ ok: true, adminName: adminProfile.full_name });
  } catch (err: unknown) {
    console.error("[Telegram Admin WebApp Auth] Error:", err);
    return NextResponse.json({ ok: false, error: "Server xatoligi" }, { status: 500 });
  }
}
