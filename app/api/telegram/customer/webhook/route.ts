import { getTelegramMiniAppUrl } from "@/lib/telegram/mini-app-links";
import { NextRequest, NextResponse } from "next/server";
import { TELEGRAM_CONFIG, verifyBotWebhookSecret, verifyCronSecret } from "@/lib/telegram/config";
import {
  sendTelegramMessage,
  answerTelegramCallbackQuery,
  editTelegramMessageText,
  escapeHtml,
} from "@/lib/telegram/client";
import { claimProcessedUpdate, failProcessedUpdate, completeProcessedResponse } from "@/lib/idempotency";
import { claimCallbackTap } from "@/lib/telegram/callback-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { logEvent, hashForLog } from "@/lib/logger";
import { UZ_MESSAGES } from "@/lib/messages/uz";
import { formatPrice, formatDateTashkent, ORDER_STATUS_UZ, fulfillmentLabel } from "@/lib/utils";
import type { TelegramUpdate, InlineKeyboardMarkup } from "@/lib/telegram/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function buildStartKeyboard(siteUrl: string): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        {
          text: "🛍️ NOMA Marketni ochish",
          web_app: { url: `${siteUrl}/xaridor/tg` },
        },
      ],
      [
        { text: "📦 Buyurtmalarim", callback_data: "my_orders" },
        { text: "ℹ️ Yordam", callback_data: "help" },
      ],
    ],
  };
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  let updateId: number | undefined;
  let userHash: string | undefined;

  try {
    if (!verifyBotWebhookSecret("customer", req.headers.get("x-telegram-bot-api-secret-token"))) {
      return completeProcessedResponse("customer", updateId, NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    }

    const update: TelegramUpdate | null = await req.json().catch(() => null);
    if (!update || !Number.isSafeInteger(update.update_id) || update.update_id < 0) {
      return NextResponse.json({ error: "Invalid update ID" }, { status: 400 });
    }
    if (!(await claimProcessedUpdate("customer", update.update_id))) {
      return NextResponse.json({ ok: true, duplicate: true });
    }
    updateId = update.update_id;

    // Marketplace bots handle personal account and order data only in private chats.
    const incoming = update.callback_query?.message ?? update.message;
    const sender = update.callback_query?.from ?? update.message?.from;
    if (!incoming || incoming.chat?.type !== "private" || !sender || String(incoming.chat.id) !== String(sender.id)) {
      if (update.callback_query) await answerTelegramCallbackQuery("customer", update.callback_query.id);
      return completeProcessedResponse("customer", updateId, NextResponse.json({ ok: true, ignored: true }));
    }

    // 1. Handle Callback Queries immediately (< 1s)
    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = cb.message?.chat.id ?? cb.from.id;
      userHash = hashForLog(cb.from.id);

      if (!(await claimCallbackTap("customer", updateId, chatId, cb.message?.message_id, cb.data))) {
        await answerTelegramCallbackQuery("customer", cb.id);
        return completeProcessedResponse("customer", updateId, NextResponse.json({ ok: true, debounced: true }));
      }

      // Answer callback immediately to stop Telegram spinner
      await answerTelegramCallbackQuery("customer", cb.id);

      if (cb.data === "my_orders") {
        await sendCustomerOrders(chatId, cb.from.id);
      } else if (cb.data === "help") {
        await sendCustomerHelp(chatId);
      } else if (cb.data === "auth_login") {
        await handleCustomerBotLogin(chatId, cb.from, cb.message?.message_id);
      } else if (cb.data === "auth_logout") {
        await handleCustomerBotLogout(chatId, cb.from.id, cb.message?.message_id);
      }

      logEvent("info", "customer_callback_handled", {
        bot: "customer",
        update_id: updateId,
        user_hash: userHash,
        latency_ms: Date.now() - startedAt,
      });
      return completeProcessedResponse("customer", updateId, NextResponse.json({ ok: true }));
    }

    // 2. Handle Text Messages
    const message = update.message;
    if (!message || !message.text) {
      return completeProcessedResponse("customer", updateId, NextResponse.json({ ok: true }));
    }

    const chatId = message.chat.id;
    const from = message.from;
    const text = message.text.trim();
    const siteUrl = TELEGRAM_CONFIG.siteUrl;
    if (from?.id) userHash = hashForLog(from.id);

    if (text.startsWith("/start")) {
      const firstName = from?.first_name || "Hurmatli mijoz";
      await sendTelegramMessage("customer", chatId, {
        text: `👋 <b>Xush kelibsiz, hurmatli ${escapeHtml(firstName)}!</b>\n\n🛍️ <b>NOMA</b> — zamonaviy kiyim-kechak va moda bozori!\n\n<i>Quyidagi tugmani bosib, do'konni oching:</i>`,
        reply_markup: buildStartKeyboard(siteUrl),
      });
    } else if (text === "/buyurtmalar") {
      await sendCustomerOrders(chatId, from?.id);
    } else if (text === "/yordam") {
      await sendCustomerHelp(chatId);
    } else if (text === "/kirish") {
      await handleCustomerBotLogin(chatId, from);
    } else if (text === "/chiqish" && from?.id) {
      await handleCustomerBotLogout(chatId, from.id);
    }

    logEvent("info", "customer_message_handled", {
      bot: "customer",
      update_id: updateId,
      user_hash: userHash,
      latency_ms: Date.now() - startedAt,
    });
    return completeProcessedResponse("customer", updateId, NextResponse.json({ ok: true }));
  } catch (err: unknown) {
    if (updateId !== undefined) await failProcessedUpdate("customer", updateId, err instanceof Error ? err.message : "Webhook handler failed");
    logEvent("error", "customer_webhook_error", {
      bot: "customer",
      update_id: updateId,
      latency_ms: Date.now() - startedAt,
      error: err instanceof Error ? err.message : "Unknown error",
    });
    return NextResponse.json({ ok: false, error: "Internal error" }, { status: 503 });
  }
}

export async function GET(req: NextRequest) {
  if (!verifyCronSecret(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    bot: "customer",
    username: TELEGRAM_CONFIG.customerBotUsername,
    status: "active",
  });
}

async function handleCustomerBotLogin(
  chatId: string | number,
  from: { id: number; first_name?: string; last_name?: string; username?: string } | undefined,
  messageId?: number
) {
  if (!from?.id) return;
  const admin = createAdminSupabaseClient();
  if (!admin) {
    await sendTelegramMessage("customer", chatId, { text: UZ_MESSAGES.common.tempError });
    return;
  }

  const tgId = from.id.toString();
  const fullName = [from.first_name, from.last_name].filter(Boolean).join(" ") || "Xaridor";

  const { data: existing, error: lookupError } = await admin
    .from("profiles")
    .select("id, is_suspended")
    .eq("telegram_id", tgId)
    .maybeSingle();

  if (lookupError) throw new Error("Customer profile lookup failed");
  if (existing?.is_suspended) {
    await sendTelegramMessage("customer", chatId, { text: UZ_MESSAGES.auth.suspended });
    return;
  }

  if (existing) {
    const { error: updateError } = await admin
      .from("profiles")
      .update({
        telegram_chat_id: chatId.toString(),
        telegram_username: from.username || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
    if (updateError) throw new Error("Customer profile update failed");
  } else {
    const dummyEmail = `tg_${tgId}@telegram.noma.uz`;
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: dummyEmail,
      email_confirm: true,
      user_metadata: { full_name: fullName, telegram_id: tgId },
    });
    if (createErr || !created.user) throw new Error("Customer account creation failed");
    {
      const { error: profileError } = await admin.from("profiles").upsert({
        id: created.user.id,
        email: dummyEmail,
        full_name: fullName,
        role: "customer",
        telegram_id: tgId,
        telegram_chat_id: chatId.toString(),
        telegram_username: from.username || null,
        is_suspended: false,
      });
      if (profileError) throw new Error("Customer profile creation failed");
    }
  }

  const keyboard = buildStartKeyboard(TELEGRAM_CONFIG.siteUrl);
  if (messageId) {
    await editTelegramMessageText("customer", chatId, messageId, UZ_MESSAGES.auth.openCustomerMiniApp, keyboard);
  } else {
    await sendTelegramMessage("customer", chatId, { text: UZ_MESSAGES.auth.openCustomerMiniApp, reply_markup: keyboard });
  }
}

async function handleCustomerBotLogout(
  chatId: string | number,
  telegramId: number,
  messageId?: number
) {
  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Customer notification preferences unavailable");

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id")
    .eq("telegram_id", telegramId.toString())
    .maybeSingle();

  if (profileError) throw new Error("Customer profile lookup failed");
  if (profile) {
    const { error: updateError } = await admin
      .from("profiles")
      .update({ telegram_chat_id: null, updated_at: new Date().toISOString() })
      .eq("id", profile.id);
    if (updateError) throw new Error("Customer logout update failed");
  }

  const keyboard = buildStartKeyboard(TELEGRAM_CONFIG.siteUrl);
  if (messageId) {
    await editTelegramMessageText("customer", chatId, messageId, UZ_MESSAGES.auth.notificationsPaused, keyboard);
  } else {
    await sendTelegramMessage("customer", chatId, { text: UZ_MESSAGES.auth.notificationsPaused, reply_markup: keyboard });
  }
}

async function sendCustomerOrders(chatId: string | number, telegramId?: number) {
  if (!telegramId) {
    await sendTelegramMessage("customer", chatId, { text: "Foydalanuvchi aniqlanmadi." });
    return;
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    await sendTelegramMessage("customer", chatId, { text: UZ_MESSAGES.common.tempError });
    return;
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, full_name, is_suspended")
    .eq("telegram_id", telegramId.toString())
    .maybeSingle();

  if (profileError) throw new Error("Customer profile lookup failed");
  if (profile?.is_suspended) {
    await sendTelegramMessage("customer", chatId, { text: UZ_MESSAGES.auth.suspended });
    return;
  }

  if (!profile) {
    await sendTelegramMessage("customer", chatId, {
      text: "Buyurtmalarni ko‘rish uchun NOMA ilovasini oching.",
      reply_markup: {
        inline_keyboard: [[{ text: "📦 Buyurtmalarim", web_app: { url: getTelegramMiniAppUrl(TELEGRAM_CONFIG.siteUrl, "customer", "orders") } }]],
      },
    });
    return;
  }

  const { data: orders, error: ordersError } = await admin
    .from("orders")
    .select("id, order_number, total_amount, status, fulfillment_type, created_at, store:stores(name)")
    .eq("customer_id", profile.id)
    .order("created_at", { ascending: false })
    .limit(5);

  if (ordersError) throw new Error("Customer orders lookup failed");
  if (!orders || orders.length === 0) {
    await sendTelegramMessage("customer", chatId, {
      text: `Hurmatli <b>${escapeHtml(profile.full_name || "mijoz")}</b>, sizda hali buyurtmalar mavjud emas.`,
      reply_markup: {
        inline_keyboard: [
          [{ text: "🛍️ Do'konni ochish", web_app: { url: `${TELEGRAM_CONFIG.siteUrl}/xaridor/tg` } }],
        ],
      },
    });
    return;
  }

  let text = `📦 <b>Oxirgi buyurtmalaringiz:</b>\n\n`;
  for (const o of orders) {
    const statusUz = fulfillmentLabel(o.status as keyof typeof ORDER_STATUS_UZ, o.fulfillment_type) || o.status;
    const storeObj = o.store as unknown as { name?: string };
    const storeName = storeObj?.name || "Do'kon";
    text += `• <b>${o.order_number}</b> (${escapeHtml(storeName)})\n`;
    text += `  Holati: <i>${statusUz}</i>\n`;
    text += `  Summa: <b>${formatPrice(o.total_amount)}</b>\n`;
    text += `  Sana: ${formatDateTashkent(o.created_at)}\n\n`;
  }

  await sendTelegramMessage("customer", chatId, {
    text,
    reply_markup: {
      inline_keyboard: [
        [{ text: "🛍️ Barcha buyurtmalarni ko'rish", web_app: { url: getTelegramMiniAppUrl(TELEGRAM_CONFIG.siteUrl, "customer", "orders") } }],
      ],
    },
  });
}

async function sendCustomerHelp(chatId: string | number) {
  const text = `ℹ️ <b>NOMA Marketplace Yordam Markazi</b>\n\n` +
    `• <b>NOMA nima?</b> — kiyim-kechak, poyabzal va aksessuar do'konlarini birlashtirgan moda marketpleysi.\n` +
    `• <b>Yetkazib berish:</b> Har bir do'kon o'z kuryeri orqali yetkazib beradi yoki do'kondan olib ketish mumkin.\n` +
    `• <b>Yordam kerakmi?</b> Profilingizdan murojaat yuborishingiz mumkin.`;

  await sendTelegramMessage("customer", chatId, {
    text,
    reply_markup: {
      inline_keyboard: [[{ text: "Yordam so‘rash", web_app: { url: getTelegramMiniAppUrl(TELEGRAM_CONFIG.siteUrl, "customer", "profile") } }]],
    },
  });
}
