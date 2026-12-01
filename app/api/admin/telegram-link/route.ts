import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { generateTelegramLinkCode } from "@/lib/telegram/crypto";
import { TELEGRAM_CONFIG } from "@/lib/telegram/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  return NextResponse.json({
    linked: Boolean(guard.ctx.profile.telegram_id),
    telegramUsername: guard.ctx.profile.telegram_username,
    botUsername: TELEGRAM_CONFIG.adminBotUsername,
  });
}

export async function POST() {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  if (guard.ctx.profile.telegram_id) {
    return NextResponse.json({ error: "Admin Telegram akkaunti allaqachon ulangan." }, { status: 409 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json({ error: "Server bazasi sozlanmagan." }, { status: 503 });
  }

  let generated: ReturnType<typeof generateTelegramLinkCode>;
  try {
    generated = generateTelegramLinkCode();
  } catch (error) {
    console.error("[Admin Telegram Link] Pepper configuration error:", error);
    return NextResponse.json({ error: "Telegram link kodi sozlanmagan." }, { status: 503 });
  }

  const { error: deleteError } = await admin
    .from("telegram_link_codes")
    .delete()
    .eq("user_id", guard.ctx.userId)
    .eq("role", "admin")
    .eq("is_used", false);

  if (deleteError) {
    console.error("[Admin Telegram Link] Could not invalidate old codes:", deleteError.message);
    return NextResponse.json({ error: "Eski ulash kodlarini yangilab bo'lmadi." }, { status: 500 });
  }

  const { error: insertError } = await admin.from("telegram_link_codes").insert({
    user_id: guard.ctx.userId,
    role: "admin",
    code_hash: generated.codeHash,
    code_prefix: generated.codePrefix,
    expires_at: generated.expiresAt.toISOString(),
  });

  if (insertError) {
    console.error("[Admin Telegram Link] Could not save link code:", insertError.message);
    return NextResponse.json({ error: "Ulash kodini saqlab bo'lmadi." }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    code: generated.plaintextCode,
    expiresAt: generated.expiresAt.toISOString(),
    deepLink: `https://t.me/${TELEGRAM_CONFIG.adminBotUsername}?start=${generated.plaintextCode}`,
    botUsername: TELEGRAM_CONFIG.adminBotUsername,
  });
}
