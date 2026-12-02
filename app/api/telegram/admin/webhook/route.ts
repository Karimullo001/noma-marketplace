import { NextRequest, NextResponse } from "next/server";
import { TELEGRAM_CONFIG, isAdminChatId, verifyBotWebhookSecret, verifyCronSecret } from "@/lib/telegram/config";
import { sendTelegramMessage, answerTelegramCallbackQuery, editTelegramMessageText } from "@/lib/telegram/client";
import { claimProcessedUpdate, releaseProcessedUpdate } from "@/lib/idempotency";
import { claimCallbackTap } from "@/lib/telegram/callback-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { generateTotpSecret, buildTotpUri, verifyTotpCode } from "@/lib/totp";
import { hashTelegramLinkCode } from "@/lib/telegram/crypto";
import { encryptSensitive, decryptSensitive } from "@/lib/crypto";
import { checkActionRateLimit } from "@/lib/rate-limit";
import { logEvent, hashForLog } from "@/lib/logger";
import { UZ_MESSAGES } from "@/lib/messages/uz";
import { formatPrice } from "@/lib/utils";
import type { TelegramUpdate } from "@/lib/telegram/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  let updateId: number | undefined;
  try {
    if (!verifyBotWebhookSecret("admin", req.headers.get("x-telegram-bot-api-secret-token"))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const update: TelegramUpdate = await req.json();
    updateId = update.update_id;
    if (typeof update.update_id === "number") {
      const claimed = await claimProcessedUpdate("admin", update.update_id);
      if (!claimed) {
        return NextResponse.json({ ok: true, duplicate: true });
      }
    }

    // 1. Strict Admin Chat ID Guard
    // Any incoming message or callback NOT from authorized Admin IDs gets NO response.
    const senderUserId = update.message?.from?.id || update.callback_query?.from?.id;
    const senderChatId = update.message?.chat.id || update.callback_query?.message?.chat.id || senderUserId;

    // Authorize the actual Telegram user, not the destination group/chat.
    if (
      !senderUserId ||
      !senderChatId ||
      !isAdminChatId(senderUserId) ||
      senderChatId.toString() !== senderUserId.toString()
    ) {
      // Silently ignore unauthorized chats
      return NextResponse.json({ ok: true, ignored: true });
    }

    // 2. Handle Callback Queries with Confirmation Steps
    if (update.callback_query) {
      if (!claimCallbackTap(senderChatId, update.callback_query.message?.message_id, update.callback_query.data)) {
        await answerTelegramCallbackQuery("admin", update.callback_query.id);
        return NextResponse.json({ ok: true, debounced: true });
      }
      await handleAdminCallback(update.callback_query, senderChatId);
      logEvent("info", "admin_callback_handled", {
        bot: "admin",
        update_id: update.update_id,
        user_hash: hashForLog(senderUserId),
        latency_ms: Date.now() - startedAt,
      });
      return NextResponse.json({ ok: true });
    }

    // 3. Handle Admin Commands
    const message = update.message;
    if (!message || !message.text) {
      return NextResponse.json({ ok: true });
    }

    const text = message.text.trim();

    if (text.startsWith("/start ")) {
      const startPayload = text.split(/\s+/)[1] || "";
      if (startPayload.startsWith("LINK-")) {
        const admin = createAdminSupabaseClient();
        if (!admin) {
          await sendTelegramMessage("admin", senderChatId, { text: "Server bazasi vaqtincha ulanmagan." });
          return NextResponse.json({ ok: true });
        }

        const codeHash = hashTelegramLinkCode(startPayload);
        const { data: linkResult, error: linkError } = await admin.rpc("redeem_admin_telegram_link_code", {
          p_code_hash: codeHash,
          p_chat_id: senderChatId.toString(),
          p_telegram_id: senderUserId.toString(),
          p_telegram_username: update.message?.from?.username || null,
        });

        if (linkError || linkResult?.success !== true) {
          await sendTelegramMessage("admin", senderChatId, {
            text: linkResult?.message || "Admin akkauntini bog‘lab bo‘lmadi. Web admin paneldan yangi kod oling.",
          });
          return NextResponse.json({ ok: true });
        }

        await sendTelegramMessage("admin", senderChatId, {
          text: "✅ Admin Telegram akkauntingiz muvaffaqiyatli ulandi. Endi /2fa_sozlash buyrug‘i bilan 2FA ni yoqing.",
        });
        return NextResponse.json({ ok: true });
      }
    }

    if (text === "/start") {
      await sendTelegramMessage("admin", senderChatId, {
        text: `🛡️ <b>NOMA Platformasi Administrator Boti</b>\n\n` +
          `Assalomu alaykum, Administrator! Siz muvaffaqiyatli autentifikatsiyadan o'tgansiz.\n\n` +
          `<b>Mavjud buyruqlar:</b>\n` +
          `• /statistika — Platforma real ko'rsatkichlari (do'konlar, tovarlar, buyurtmalar, GMV)\n` +
          `• /panel — Veb admin paneliga kirish`,
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "📱 Admin Mini App",
                web_app: {
                  url: `${TELEGRAM_CONFIG.siteUrl}/admin/tg`,
                },
              },
            ],
            [
              {
                text: "📊 Statistikani ko'rish",
                callback_data: "admin_stats",
              },
            ],
            [
              {
                text: "🌐 Veb Admin Panel",
                url: `${TELEGRAM_CONFIG.siteUrl}/admin`,
              },
            ],
          ],
        },
      });
      return NextResponse.json({ ok: true });
    }

    if (text === "/statistika") {
      await sendAdminStatistics(senderChatId);
      return NextResponse.json({ ok: true });
    }

    if (text === "/panel") {
      await sendTelegramMessage("admin", senderChatId, {
        text: `🌐 <b>NOMA Veb Admin Paneli:</b>\n<a href="${TELEGRAM_CONFIG.siteUrl}/admin">${TELEGRAM_CONFIG.siteUrl}/admin</a>`,
        disable_web_page_preview: true,
      });
      return NextResponse.json({ ok: true });
    }

    if (text === "/2fa_sozlash") {
      await handleAdmin2FASetup(senderChatId);
      return NextResponse.json({ ok: true });
    }

    if (text.startsWith("/tasdiq")) {
      const code = text.split(/\s+/)[1] || "";
      await handleAdmin2FAVerify(senderChatId, code);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    console.error("[Telegram Admin Webhook] Error:", err);
    if (typeof updateId === "number") {
      try {
        await releaseProcessedUpdate("admin", updateId);
      } catch (releaseError) {
        console.error("[Telegram admin Webhook] Failed to release update claim:", releaseError);
      }
    }
    return NextResponse.json({ ok: false, error: "Temporary processing failure" }, { status: 503 });
  }
}

export async function GET(req: NextRequest) {
  if (!verifyCronSecret(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    bot: "admin",
    username: TELEGRAM_CONFIG.adminBotUsername,
    status: "active",
  });
}

/**
 * Calculates and sends real platform statistics to the administrator.
 */
async function sendAdminStatistics(chatId: string | number) {
  const admin = createAdminSupabaseClient();
  if (!admin) {
    await sendTelegramMessage("admin", chatId, { text: "Baza ulanmagan." });
    return;
  }

  const [storesRes, prodsRes, ordersRes, appsRes] = await Promise.all([
    admin.from("stores").select("id, status"),
    admin.from("products").select("id", { count: "exact" }).eq("is_active", true).eq("is_archived", false),
    admin.from("orders").select("id, total_amount, status, payment_status"),
    admin.from("seller_applications").select("id", { count: "exact" }).eq("status", "pending"),
  ]);

  const allStores = storesRes.data || [];
  const activeStores = allStores.filter((s) => s.status === "active").length;
  const suspendedStores = allStores.filter((s) => s.status === "suspended").length;

  const totalProducts = prodsRes.count || 0;
  const pendingApps = appsRes.count || 0;

  const allOrders = ordersRes.data || [];
  const totalOrders = allOrders.length;
  const validOrders = allOrders.filter((o) => o.status !== "rejected" && o.status !== "cancelled");
  const totalGMV = validOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
  const paidToSeller = validOrders
    .filter((o) => ["paid_to_seller", "paid"].includes(o.payment_status))
    .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
  const outstandingPayments = validOrders
    .filter((o) => !["paid_to_seller", "paid", "refunded"].includes(o.payment_status))
    .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);

  const text = `📊 <b>NOMA Platformasi Ko'rsatkichlari:</b>\n\n` +
    `🏪 <b>Do'konlar:</b>\n` +
    `• Jami: <b>${allStores.length}</b> ta\n` +
    `• Faol: <b>${activeStores}</b> ta\n` +
    `• To'xtatilgan: <b>${suspendedStores}</b> ta\n\n` +
    `👗 <b>Mahsulotlar:</b> <b>${totalProducts}</b> ta faol tovar\n` +
    `📝 <b>Kutilayotgan arizalar:</b> <b>${pendingApps}</b> ta yangi sotuvchi\n\n` +
    `📦 <b>Buyurtmalar:</b> <b>${totalOrders}</b> ta\n` +
    `💰 <b>Umumiy aylanma (GMV):</b> <b>${formatPrice(totalGMV)}</b>\n` +
    `✅ <b>Sotuvchiga to'langan:</b> <b>${formatPrice(paidToSeller)}</b>\n` +
    `⏳ <b>To'lov kutilmoqda:</b> <b>${formatPrice(outstandingPayments)}</b>`;

  await sendTelegramMessage("admin", chatId, {
    text,
    reply_markup: {
      inline_keyboard: [
        [{ text: "🔄 Yangilash", callback_data: "admin_stats" }],
        [{ text: "🌐 Admin Panel", url: `${TELEGRAM_CONFIG.siteUrl}/admin` }],
      ],
    },
  });
}

/**
 * Handles admin callbacks with confirmation steps and writes to audit_logs.
 */
async function handleAdminCallback(
  cb: { id: string; data?: string; message?: { message_id: number; text?: string } },
  chatId: string | number
) {
  const data = cb.data;
  if (!data) return;

  const admin = createAdminSupabaseClient();
  if (!admin) return;

  if (data === "admin_stats") {
    await answerTelegramCallbackQuery("admin", cb.id);
    await sendAdminStatistics(chatId);
    return;
  }

  // Destructive Step 1: Confirmation Request
  if (data.startsWith("ask_suspend_store:")) {
    const storeId = data.replace("ask_suspend_store:", "");
    await answerTelegramCallbackQuery("admin", cb.id);

    if (cb.message?.message_id) {
      await editTelegramMessageText(
        "admin",
        chatId,
        cb.message.message_id,
        (cb.message.text || "") + "\n\n⚠️ <b>DIQQAT:</b> Ushbu do'konni rostdan ham to'xtatmoqchimisiz? (Do'kon mahsulotlari marketpleysdan o'chiriladi)",
        {
          inline_keyboard: [
            [
              { text: "🛑 Ha, to'xtatilsin", callback_data: `confirm_suspend_store:${storeId}` },
              { text: "Bekor qilish", callback_data: `cancel_action` },
            ],
          ],
        }
      );
    }
    return;
  }

  // Destructive Step 2: Confirmed Action -> Write to audit_logs
  if (data.startsWith("confirm_suspend_store:")) {
    const storeId = data.replace("confirm_suspend_store:", "");

    const { data: store, error: updateErr } = await admin
      .from("stores")
      .update({ status: "suspended", updated_at: new Date().toISOString() })
      .eq("id", storeId)
      .select("name")
      .single();

    if (updateErr) {
      await answerTelegramCallbackQuery("admin", cb.id, "Xatolik yuz berdi", true);
      return;
    }

    // Write audit log
    await admin.from("audit_logs").insert({
      actor_email: "telegram_admin",
      action: "store_suspended_via_telegram",
      entity_type: "store",
      entity_id: storeId,
      details: {
        store_name: store?.name,
        admin_chat_id: chatId.toString(),
      },
    });

    await answerTelegramCallbackQuery("admin", cb.id, "Do'kon to'xtatildi!");
    if (cb.message?.message_id) {
      await editTelegramMessageText(
        "admin",
        chatId,
        cb.message.message_id,
        (cb.message.text || "") + `\n\n✅ <b>Do'kon to'xtatildi (${store?.name || storeId}).</b> Audit jurnaliga yozildi.`
      );
    }
    return;
  }

  if (data === "cancel_action") {
    await answerTelegramCallbackQuery("admin", cb.id, "Amal bekor qilindi.");
    if (cb.message?.message_id && cb.message?.text) {
      await editTelegramMessageText(
        "admin",
        chatId,
        cb.message.message_id,
        cb.message.text + "\n\n<i>Amal bekor qilindi.</i>"
      );
    }
    return;
  }
}

async function handleAdmin2FASetup(chatId: string | number) {
  const admin = createAdminSupabaseClient();
  if (!admin) return;

  const tgId = chatId.toString();
  const { data: existing, error: lookupError } = await admin
    .from("admin_users")
    .select("id, totp_secret_encrypted, totp_enabled")
    .eq("telegram_id", tgId)
    .maybeSingle();

  if (lookupError) {
    console.error("[Admin 2FA] Failed to load admin record:", lookupError.message);
    await sendTelegramMessage("admin", chatId, { text: "Admin yozuvini tekshirib bo'lmadi. Keyinroq qayta urinib ko'ring." });
    return;
  }

  // Security rule: /2fa_sozlash only works when totp_secret IS NULL / not enabled
  if (existing?.totp_enabled || existing?.totp_secret_encrypted) {
    await sendTelegramMessage("admin", chatId, { text: UZ_MESSAGES.admin.totpAlreadyEnabled });
    return;
  }

  const secret = generateTotpSecret();
  const encrypted = encryptSensitive(secret);
  const uri = buildTotpUri(secret, tgId);

  const { error: setupWriteError } = await admin.from("admin_users").upsert(
    {
      telegram_id: tgId,
      role: "superadmin",
      totp_secret_encrypted: encrypted.ciphertext,
      totp_key_version: encrypted.keyVersion,
      totp_enabled: false,
      is_active: true,
    },
    { onConflict: "telegram_id" }
  );

  if (setupWriteError) {
    console.error("[Admin 2FA] Failed to persist TOTP secret:", setupWriteError.message);
    await sendTelegramMessage("admin", chatId, { text: "2FA kalitini saqlab bo'lmadi. Yangi urinish qiling." });
    return;
  }

  await sendTelegramMessage("admin", chatId, {
    text: `🔐 <b>2FA (TOTP) Sozlash</b>\n\n` +
      `Authenticator ilovasiga quyidagi kalitni qo'shing:\n<code>${secret}</code>\n\n` +
      `Yoki URI:\n<code>${uri}</code>\n\n` +
      `Tasdiqlash uchun ilovadan olingan 6 xonali kodni yuboring:\n<code>/tasdiq 123456</code>`,
  });
}

async function handleAdmin2FAVerify(chatId: string | number, code: string) {
  const admin = createAdminSupabaseClient();
  if (!admin) return;

  const tgId = chatId.toString();
  const rl = await checkActionRateLimit(admin, `totp:${tgId}`, "totpVerify");
  if (!rl.allowed) {
    await sendTelegramMessage("admin", chatId, { text: rl.message || UZ_MESSAGES.common.rateLimited });
    return;
  }

  const { data: adminRow, error: adminLookupError } = await admin
    .from("admin_users")
    .select("id, totp_secret_encrypted, totp_key_version, totp_enabled, is_active")
    .eq("telegram_id", tgId)
    .maybeSingle();

  if (adminLookupError) {
    console.error("[Admin 2FA] Failed to load TOTP record:", adminLookupError.message);
    await sendTelegramMessage("admin", chatId, { text: "2FA yozuvini tekshirib bo'lmadi. Keyinroq qayta urinib ko'ring." });
    return;
  }

  if (!adminRow?.is_active || !adminRow?.totp_secret_encrypted || !adminRow.totp_key_version) {
    await sendTelegramMessage("admin", chatId, { text: "Avval /2fa_sozlash buyrug'ini bering." });
    return;
  }

  const secret = decryptSensitive(adminRow.totp_secret_encrypted, adminRow.totp_key_version);
  if (!verifyTotpCode(secret, code)) {
    await sendTelegramMessage("admin", chatId, { text: UZ_MESSAGES.admin.totpInvalid });
    return;
  }

  if (!adminRow.totp_enabled) {
    const { error: enableError } = await admin
      .from("admin_users")
      .update({ totp_enabled: true, updated_at: new Date().toISOString() })
      .eq("id", adminRow.id);

    if (enableError) {
      console.error("[Admin 2FA] Failed to enable TOTP:", enableError.message);
      await sendTelegramMessage("admin", chatId, { text: "2FA ni faollashtirib bo'lmadi. Keyinroq qayta urinib ko'ring." });
      return;
    }

    for (const superId of TELEGRAM_CONFIG.adminChatIds) {
      await sendTelegramMessage("admin", superId, {
        text: `🔔 <b>2FA Yangilandi:</b> Admin <code>${tgId}</code> 2FA (TOTP) ni muvaffaqiyatli faollashtirdi.`,
      });
    }
  }

  const { error: sessionWriteError } = await admin.from("app_settings").upsert({
    key: `totp_session_${tgId}`,
    value: { verified_at: new Date().toISOString(), expires_at: new Date(Date.now() + 15 * 60_000).toISOString() },
    updated_at: new Date().toISOString(),
  });

  if (sessionWriteError) {
    console.error("[Admin 2FA] Failed to persist verified session:", sessionWriteError.message);
    await sendTelegramMessage("admin", chatId, { text: "2FA tekshirildi, ammo sessiya saqlanmadi. Qayta /tasdiq qiling." });
    return;
  }

  await sendTelegramMessage("admin", chatId, { text: UZ_MESSAGES.admin.totpSetupSuccess });
}
