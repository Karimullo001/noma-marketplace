import { telegramSessionResponse } from "@/lib/telegram/payment-context";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { TELEGRAM_CONFIG, getAdminEmailForTelegramId, isAdminChatId } from "@/lib/telegram/config";
import { validateTelegramWebAppData } from "@/lib/telegram/crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

function identityConflict() {
  return NextResponse.json(
    { ok: false, error: "Bu Telegram hisobi boshqa profilga bog‘langan yoki bog‘lanish o‘zgargan. NOMA ma’muriyatiga murojaat qiling." },
    { status: 409 }
  );
}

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

    // Telegram's verified initData signature and this exact allowlist are the
    // only entry gate. No Google, password, or user-supplied email is accepted.
    if (!isAdminChatId(telegramId)) {
      return NextResponse.json(
        { ok: false, error: "Ushbu Telegram hisob NOMA administratorlari ro'yxatida yo'q." },
        { status: 403 }
      );
    }

    const admin = createAdminSupabaseClient();
    if (!admin) {
      return NextResponse.json({ ok: false, error: "Server bazasi sozlanmagan." }, { status: 503 });
    }

    const profileFields = "id, email, full_name, role, is_suspended, telegram_id";
    const { data: linkedProfile, error: linkedProfileError } = await admin
      .from("profiles")
      .select(profileFields)
      .eq("telegram_id", telegramId)
      .maybeSingle();

    if (linkedProfileError) {
      console.error("[Telegram Admin WebApp Auth] Linked profile lookup failed:", linkedProfileError?.code ?? "unknown");
      return NextResponse.json({ ok: false, error: "Administrator profili tekshirilmadi." }, { status: 503 });
    }

    // An existing identity must never be silently moved or promoted.
    if (linkedProfile && linkedProfile.role !== "admin") return identityConflict();

    let adminProfile = linkedProfile;

    // Attach the existing, unlinked owner-admin profile to the first ID in the
    // two-ID allowlist. Other allowlisted IDs receive their own internal identity.
    if (!adminProfile && telegramId === TELEGRAM_CONFIG.adminChatIds[0]) {
      const { data: unlinkedProfiles, error: unlinkedError } = await admin
        .from("profiles")
        .select(profileFields)
        .eq("role", "admin")
        .is("telegram_id", null)
        .limit(2);

      if (unlinkedError) {
        console.error("[Telegram Admin WebApp Auth] Unlinked profile lookup failed:", unlinkedError?.code ?? "unknown");
        return NextResponse.json({ ok: false, error: "Administrator profili tekshirilmadi." }, { status: 503 });
      }

      if (unlinkedProfiles?.length === 1) {
        adminProfile = unlinkedProfiles[0];
      }
    }

    const adminEmail = getAdminEmailForTelegramId(telegramId);
    if (!adminProfile && !adminEmail) {
      return NextResponse.json({ ok: false, error: "Administrator identifikatori yaratilmagan." }, { status: 503 });
    }

    // Resolve a pre-existing administrator profile by configured email without
    // ever promoting a customer/seller account.
    if (!adminProfile && adminEmail) {
      const { data: emailProfile, error: emailProfileError } = await admin
        .from("profiles")
        .select(profileFields)
        .ilike("email", adminEmail)
        .maybeSingle();

      if (emailProfileError) {
        console.error("[Telegram Admin WebApp Auth] Email profile lookup failed:", emailProfileError?.code ?? "unknown");
        return NextResponse.json({ ok: false, error: "Administrator profili tekshirilmadi." }, { status: 503 });
      }
      if (
        emailProfile?.role === "admin" &&
        (!emailProfile.telegram_id || emailProfile.telegram_id === telegramId)
      ) {
        adminProfile = emailProfile;
      } else if (emailProfile) {
        return NextResponse.json({ ok: false, error: "Ushbu hisob admin sifatida ro'yxatdan o'tmagan." }, { status: 403 });
      }
    }

    // Provision a separate Supabase identity for the second allowlisted admin.
    if (!adminProfile && adminEmail) {
      const { data: authUsers, error: listError } = await admin.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      if (listError) {
        console.error("[Telegram Admin WebApp Auth] Auth user lookup failed:", listError?.code ?? "unknown");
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
          console.error("[Telegram Admin WebApp Auth] Admin account provisioning failed:", createError?.code ?? "unknown");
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
            telegram_chat_id: telegramId,
            telegram_username: tgUser.username || null,
            is_suspended: false,
          },
          { onConflict: "id" }
        )
        .select(profileFields)
        .single();

      if (provisionError?.code === "23505") return identityConflict();
      if (provisionError || !provisionedProfile) {
        console.error("[Telegram Admin WebApp Auth] Admin profile provisioning failed:", provisionError?.code ?? "unknown");
        return NextResponse.json({ ok: false, error: "Administrator profili yaratilmadi." }, { status: 503 });
      }
      adminProfile = provisionedProfile;
    }

    if (!adminProfile) {
      return NextResponse.json({ ok: false, error: "Administrator profili topilmadi." }, { status: 503 });
    }

    const sessionEmail = adminProfile.email || adminEmail;
    if (!sessionEmail) {
      return NextResponse.json({ ok: false, error: "Administrator sessiyasi uchun email identifikatori yo'q." }, { status: 503 });
    }

    if (adminProfile.role !== "admin") {
      return NextResponse.json({ ok: false, error: "Ushbu hisob administrator profiliga ega emas." }, { status: 403 });
    }
    if (adminProfile.is_suspended) {
      return NextResponse.json({ ok: false, error: "Administrator hisobi vaqtincha bloklangan." }, { status: 403 });
    }

    const identityUpdate = admin
      .from("profiles")
      .update({
        telegram_id: telegramId,
        telegram_chat_id: String(tgUser.id),
        telegram_username: tgUser.username || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", adminProfile.id)
      .eq("role", "admin")
      .eq("is_suspended", false);

    const { data: updatedIdentity, error: identityUpdateError } = await (
      adminProfile.telegram_id === null
        ? identityUpdate.is("telegram_id", null)
        : identityUpdate.eq("telegram_id", telegramId)
    ).select("id").maybeSingle();

    if (identityUpdateError?.code === "23505") return identityConflict();
    if (identityUpdateError) {
      console.error("[Telegram Admin WebApp Auth] Telegram identity update failed:", identityUpdateError?.code ?? "unknown");
      return NextResponse.json({ ok: false, error: "Telegram admin profili bog'lanmadi." }, { status: 503 });
    }

    if (!updatedIdentity) return identityConflict();

    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: sessionEmail,
    });

    if (linkErr || !linkData?.properties?.hashed_token) {
      console.error("[Telegram Admin WebApp Auth] Session link generation failed:", linkErr?.code ?? "unknown");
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

    return telegramSessionResponse({ ok: true, adminName: adminProfile.full_name });
  } catch (err: unknown) {
    console.error("[Telegram Admin WebApp Auth] Error:", err);
    return NextResponse.json({ ok: false, error: "Server xatoligi" }, { status: 500 });
  }
}
