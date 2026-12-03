import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { TELEGRAM_CONFIG, getAdminEmailForTelegramId, isAdminChatId } from "@/lib/telegram/config";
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
    const telegramId = String(tgUser.id);
    const adminEmail = getAdminEmailForTelegramId(telegramId);

    // A valid Telegram WebApp signature + the two-ID allowlist is the only admin entry gate.
    if (!isAdminChatId(telegramId) || !adminEmail) {
      return NextResponse.json(
        { ok: false, error: "Ushbu Telegram hisob NOMA administratorlari ro'yxatida yo'q." },
        { status: 403 }
      );
    }

    const admin = createAdminSupabaseClient();
    if (!admin) {
      return NextResponse.json({ ok: false, error: "Server bazasi sozlanmagan." }, { status: 503 });
    }

    const { data: initialAdminProfile, error: profileError } = await admin
      .from("profiles")
      .select("id, email, full_name, role, is_suspended")
      .ilike("email", adminEmail)
      .maybeSingle();
    let adminProfile = initialAdminProfile;

    if (profileError) {
      console.error("[Telegram Admin WebApp Auth] Profile lookup failed:", profileError);
      return NextResponse.json({ ok: false, error: "Administrator profili tekshirilmadi." }, { status: 503 });
    }

    // Provision the second allowlisted administrator on first signed Telegram login.
    // Existing non-admin accounts are never promoted by this flow.
    if (!adminProfile) {
      const { data: authUsers, error: listError } = await admin.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      if (listError) {
        console.error("[Telegram Admin WebApp Auth] Auth user lookup failed:", listError);
        return NextResponse.json({ ok: false, error: "Administrator hisobi topilmadi." }, { status: 503 });
      }

      let authUser = authUsers.users.find((user) => user.email?.toLowerCase() === adminEmail);
      if (!authUser) {
        const { data: created, error: createError } = await admin.auth.admin.createUser({
          email: adminEmail,
          email_confirm: true,
          user_metadata: {
            full_name: [tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ") || "NOMA Administrator",
          },
        });
        if (createError || !created.user) {
          console.error("[Telegram Admin WebApp Auth] Admin account provisioning failed:", createError);
          return NextResponse.json({ ok: false, error: "Administrator hisobi yaratilmadi." }, { status: 503 });
        }
        authUser = created.user;
      }

      const fullName =
        [tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ") || "NOMA Administrator";
      const { data: provisionedProfile, error: provisionError } = await admin
        .from("profiles")
        .upsert(
          {
            id: authUser.id,
            email: adminEmail,
            full_name: fullName,
            role: "admin",
            telegram_id: telegramId,
            telegram_chat_id: String(tgUser.id),
            telegram_username: tgUser.username || null,
            is_suspended: false,
          },
          { onConflict: "id" }
        )
        .select("id, email, full_name, role, is_suspended")
        .single();

      if (provisionError || !provisionedProfile) {
        console.error("[Telegram Admin WebApp Auth] Admin profile provisioning failed:", provisionError);
        return NextResponse.json({ ok: false, error: "Administrator profili yaratilmadi." }, { status: 503 });
      }
      adminProfile = provisionedProfile;
    }

    if (adminProfile.role !== "admin") {
      return NextResponse.json({ ok: false, error: "Ushbu hisob administrator profiliga ega emas." }, { status: 403 });
    }
    if (adminProfile.is_suspended) {
      return NextResponse.json({ ok: false, error: "Administrator hisobi vaqtincha bloklangan." }, { status: 403 });
    }

    const { error: identityUpdateError } = await admin
      .from("profiles")
      .update({
        telegram_id: telegramId,
        telegram_chat_id: String(tgUser.id),
        telegram_username: tgUser.username || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", adminProfile.id);

    if (identityUpdateError) {
      console.error("[Telegram Admin WebApp Auth] Telegram identity update failed:", identityUpdateError);
      return NextResponse.json({ ok: false, error: "Telegram admin profili bog'lanmadi." }, { status: 503 });
    }

    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: adminEmail,
    });

    if (linkErr || !linkData?.properties?.hashed_token) {
      console.error("[Telegram Admin WebApp Auth] Session link generation failed:", linkErr);
      return NextResponse.json({ ok: false, error: "Admin sessiyasi yaratilmadi." }, { status: 500 });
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
