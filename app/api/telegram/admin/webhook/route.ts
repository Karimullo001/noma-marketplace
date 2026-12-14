import {adminVerified} from "@/lib/auth/admin-factor";
import { NextRequest, NextResponse } from "next/server";
import { TELEGRAM_CONFIG, isAdminChatId, verifyBotWebhookSecret, verifyCronSecret } from "@/lib/telegram/config";
import { escapeHtml, sendTelegramMessage, answerTelegramCallbackQuery, editTelegramMessageText } from "@/lib/telegram/client";
import { claimProcessedUpdate, failProcessedUpdate, completeProcessedResponse } from "@/lib/idempotency";
import { claimCallbackTap } from "@/lib/telegram/callback-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { getTelegramMiniAppUrl } from "@/lib/telegram/mini-app-links";
import { logEvent, hashForLog } from "@/lib/logger";
import { formatPrice } from "@/lib/utils";
import type { TelegramUpdate } from "@/lib/telegram/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function adminPanelButton() {
  return { text: "🛡️ Admin panelini ochish", web_app: { url: `${TELEGRAM_CONFIG.siteUrl}/admin/tg` } };
}


function adminSubscriptionsButton() {
  return {
    text: "💳 Obuna to‘lovlari",
    web_app: { url: getTelegramMiniAppUrl(TELEGRAM_CONFIG.siteUrl, "admin", "subscriptions") },
  };
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  let updateId: number | undefined;
  try {
    if (!verifyBotWebhookSecret("admin", req.headers.get("x-telegram-bot-api-secret-token"))) {
      return completeProcessedResponse("admin", updateId, NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    }

    const update: TelegramUpdate | null = await req.json().catch(() => null);
    if (!update || !Number.isSafeInteger(update.update_id) || update.update_id < 0) {
      return NextResponse.json({ error: "Invalid update ID" }, { status: 400 });
    }
    // Marketplace bots handle personal account and order data only in private chats.
    const incoming = update.callback_query?.message ?? update.message;
    const sender = update.callback_query?.from ?? update.message?.from;
    if (!incoming || incoming.chat?.type !== "private" || !sender || String(incoming.chat.id) !== String(sender.id)) {
      if (update.callback_query) await answerTelegramCallbackQuery("admin", update.callback_query.id);
      return NextResponse.json({ ok: true, ignored: true });
    }

    // 1. Strict Admin Chat ID Guard
    // Any incoming message or callback NOT from authorized Admin IDs gets NO response.
    const senderChatId = update.message?.chat.id || update.callback_query?.message?.chat.id;

    if (!senderChatId || !isAdminChatId(sender.id) || !isAdminChatId(senderChatId)) {
      // Silently ignore unauthorized chats
      return NextResponse.json({ ok: true, ignored: true });
    }

    if (!(await claimProcessedUpdate("admin", update.update_id))) {
      return NextResponse.json({ ok: true, duplicate: true });
    }
    updateId = update.update_id;

    // 2. Handle Callback Queries with Confirmation Steps
    if (update.callback_query) {
      if (!(await claimCallbackTap("admin", updateId, senderChatId, update.callback_query.message?.message_id, update.callback_query.data))) {
        await answerTelegramCallbackQuery("admin", update.callback_query.id);
        return completeProcessedResponse("admin", updateId, NextResponse.json({ ok: true, debounced: true }));
      }
      await handleAdminCallback(update.callback_query, senderChatId);
      logEvent("info", "admin_callback_handled", {
        bot: "admin",
        update_id: update.update_id,
        user_hash: hashForLog(senderChatId),
        latency_ms: Date.now() - startedAt,
      });
      return completeProcessedResponse("admin", updateId, NextResponse.json({ ok: true }));
    }

    // 3. Handle Admin Commands
    const message = update.message;
    if (!message || !message.text) {
      return completeProcessedResponse("admin", updateId, NextResponse.json({ ok: true }));
    }

    const text = message.text.trim();

    if (text === "/start") {
      await sendTelegramMessage("admin", senderChatId, {
        text: `🛡️ <b>NOMA Admin</b>\n\n` +
          `Siz ruxsat berilgan administrator Telegram hisobidasiz.\n` +
          `Boshqaruv panelini bir tugma bilan oching yoki qisqa statistikani ko'ring.`,
        reply_markup: {
          inline_keyboard: [
            [adminPanelButton()],
            [adminSubscriptionsButton()],
            [
              {
                text: "📊 Statistika",
                callback_data: "admin_stats",
              },
            ],
          ],
        },
      });
      return completeProcessedResponse("admin", updateId, NextResponse.json({ ok: true }));
    }

    if (text === "/statistika") {
      await sendAdminStatistics(senderChatId);
      return completeProcessedResponse("admin", updateId, NextResponse.json({ ok: true }));
    }

    if (text === "/obunalar") {
      await sendTelegramMessage("admin", senderChatId, {
        text: "💳 Obuna to‘lovlarini tekshirish",
        reply_markup: { inline_keyboard: [[adminSubscriptionsButton()]] },
      });
      return completeProcessedResponse("admin", updateId, NextResponse.json({ ok: true }));
    }

    if (text === "/panel") {
      await sendTelegramMessage("admin", senderChatId, {
        text: "🛡️ NOMA admin paneli",
        reply_markup: { inline_keyboard: [[adminPanelButton()]] },
      });
      return completeProcessedResponse("admin", updateId, NextResponse.json({ ok: true }));
    }

    return completeProcessedResponse("admin", updateId, NextResponse.json({ ok: true }));
  } catch (err: unknown) {
    if (updateId !== undefined) await failProcessedUpdate("admin", updateId, err instanceof Error ? err.message : "Webhook handler failed");
    console.error("[Telegram Admin Webhook] Error:", err);
    return NextResponse.json({ ok: false, error: "Internal error" }, { status: 503 });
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

  const [storesRes, activeRes, suspendedRes, prodsRes, ordersRes, appsRes] = await Promise.all([
    admin.from("stores").select("id", { count: "exact", head: true }),
    admin.from("stores").select("id", { count: "exact", head: true }).eq("status", "active"),
    admin.from("stores").select("id", { count: "exact", head: true }).eq("status", "suspended"),
    admin.from("products").select("id", { count: "exact", head: true }).eq("is_active", true).eq("is_archived", false),
    admin.rpc("marketplace_order_analytics", { p_store_id: null }),
    admin.from("seller_applications").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);

  if (!ordersRes.data || [storesRes, activeRes, suspendedRes, prodsRes, ordersRes, appsRes].some((result) => result.error)) {
    throw new Error("Admin statistics query failed");
  }
  const { totalOrders, totalRevenue } = ordersRes.data;

  const text = `📊 <b>NOMA Platformasi Ko'rsatkichlari:</b>\n\n` +
    `🏪 <b>Do'konlar:</b>\n` +
    `• Jami: <b>${storesRes.count ?? 0}</b> ta\n` +
    `• Faol: <b>${activeRes.count ?? 0}</b> ta\n` +
    `• To'xtatilgan: <b>${suspendedRes.count ?? 0}</b> ta\n\n` +
    `👗 <b>Mahsulotlar:</b> <b>${prodsRes.count ?? 0}</b> ta faol tovar\n` +
    `📝 <b>Kutilayotgan arizalar:</b> <b>${appsRes.count ?? 0}</b> ta yangi sotuvchi\n\n` +
    `📦 <b>Buyurtmalar:</b> <b>${totalOrders}</b> ta\n` +
    `💰 <b>Umumiy aylanma (GMV):</b> <b>${formatPrice(totalRevenue)}</b>`;

  await sendTelegramMessage("admin", chatId, {
    text,
    reply_markup: {
      inline_keyboard: [
        [{ text: "🔄 Yangilash", callback_data: "admin_stats" }],
        [adminPanelButton()],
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
  if (data.startsWith("ask_suspend_store:") || data.startsWith("suspend_store:")) {
    const storeId = data.split(":")[1];
    await answerTelegramCallbackQuery("admin", cb.id);

    if (cb.message?.message_id) {
      await editTelegramMessageText(
        "admin",
        chatId,
        cb.message.message_id,
        escapeHtml(cb.message.text || "") + "\n\n⚠️ <b>DIQQAT:</b> Ushbu do'konni rostdan ham to'xtatmoqchimisiz? (Do'kon mahsulotlari marketpleysdan o'chiriladi)",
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
    if (!(await adminVerified(String(chatId),true))) {
      await answerTelegramCallbackQuery("admin",cb.id,"Panelga kirib 2FA kodini tasdiqlang, so‘ng qayta bosing.",true);
      await sendTelegramMessage("admin",chatId,{text:"2FA tasdiqlash",reply_markup:{inline_keyboard:[[adminPanelButton()]]}});
      return;
    }
    const storeId = data.replace("confirm_suspend_store:", "");

    const { data: decision, error: updateErr } = await admin.rpc("suspend_store_from_telegram", {
      p_store_id: storeId,
      p_admin_chat_id: chatId.toString(),
    });
    if (updateErr) throw new Error("Store suspension failed");
    if (!decision?.found) {
      await answerTelegramCallbackQuery("admin", cb.id, "Do'kon topilmadi.", true);
      return;
    }
    if (!decision.changed) {
      await answerTelegramCallbackQuery("admin", cb.id, "Do'kon avval to'xtatilgan.");
      return;
    }

    await answerTelegramCallbackQuery("admin", cb.id, "Do'kon to'xtatildi!");
    if (cb.message?.message_id) {
      await editTelegramMessageText(
        "admin",
        chatId,
        cb.message.message_id,
        escapeHtml(cb.message.text || "") + `\n\n✅ <b>Do'kon to'xtatildi (${escapeHtml(decision.name || storeId)}).</b> Audit jurnaliga yozildi.`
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
        escapeHtml(cb.message.text) + "\n\n<i>Amal bekor qilindi.</i>"
      );
    }
    return;
  }
}

