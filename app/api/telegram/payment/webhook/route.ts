import { NextRequest, NextResponse } from "next/server";
import { TELEGRAM_CONFIG, isAdminChatId, verifyBotWebhookSecret, verifyCronSecret } from "@/lib/telegram/config";
import {
  sendTelegramMessage,
  answerTelegramCallbackQuery,
  editTelegramMessageText,
} from "@/lib/telegram/client";
import { claimProcessedUpdate } from "@/lib/idempotency";
import { claimCallbackTap } from "@/lib/telegram/callback-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { logEvent, hashForLog } from "@/lib/logger";
import { UZ_MESSAGES } from "@/lib/messages/uz";
import { formatPrice } from "@/lib/utils";
import type { TelegramUpdate } from "@/lib/telegram/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    if (!verifyBotWebhookSecret("payment", req.headers.get("x-telegram-bot-api-secret-token"))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const update: TelegramUpdate = await req.json();
    if (typeof update.update_id === "number") {
      const claimed = await claimProcessedUpdate("payment", update.update_id);
      if (!claimed) {
        return NextResponse.json({ ok: true, duplicate: true });
      }
    }

    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = cb.message?.chat.id ?? cb.from.id;
      if (!claimCallbackTap(chatId, cb.message?.message_id, cb.data)) {
        await answerTelegramCallbackQuery("payment", cb.id);
        return NextResponse.json({ ok: true, debounced: true });
      }

      if (cb.data?.startsWith("pay_approve:")) {
        const reqId = cb.data.replace("pay_approve:", "");
        const admin = createAdminSupabaseClient();
        if (admin) {
          const { data: rpcRes } = await admin.rpc("approve_payment_request", {
            p_request_id: reqId,
            p_admin_tg_id: cb.from.id.toString(),
          });
          if (rpcRes?.already_decided) {
            await answerTelegramCallbackQuery(
              "payment",
              cb.id,
              `Allaqachon ko'rib chiqilgan (${rpcRes.decided_by})`,
              true
            );
            return NextResponse.json({ ok: true });
          }
          await answerTelegramCallbackQuery("payment", cb.id, "To'lov tasdiqlandi!");
          if (cb.message?.message_id && cb.message?.text) {
            await editTelegramMessageText(
              "payment",
              chatId,
              cb.message.message_id,
              cb.message.text + `\n\n✅ <b>TASDIQLANDI</b> (${cb.from.id})`
            );
          }
        }
      } else {
        await answerTelegramCallbackQuery("payment", cb.id);
      }

      logEvent("info", "payment_callback_handled", {
        bot: "payment",
        update_id: update.update_id,
        user_hash: hashForLog(cb.from.id),
        latency_ms: Date.now() - startedAt,
      });
      return NextResponse.json({ ok: true });
    }

    const message = update.message;
    if (!message) return NextResponse.json({ ok: true });
    const chatId = message.chat.id;
    const text = message.text?.trim() || "";

    if (text.startsWith("/start")) {
      const token = text.split(/\s+/)[1]?.replace(/^pay_/, "");
      if (token) {
        const admin = createAdminSupabaseClient();
        if (admin) {
          const { data: reqRow } = await admin
            .from("payment_requests")
            .select("*")
            .eq("token", token)
            .maybeSingle();

          if (!reqRow || reqRow.telegram_id !== (message.from?.id.toString() || "")) {
            await sendTelegramMessage("payment", chatId, {
              text: "❌ To'lov havolasi topilmadi yoki sizga tegishli emas.",
            });
            return NextResponse.json({ ok: true });
          }

          await sendTelegramMessage("payment", chatId, {
            text: `💳 <b>To'lov so'rovi</b>\n\n` +
              `Tarif: <b>${reqRow.plan}</b>\n` +
              `Summa: <b>${formatPrice(reqRow.amount_uzs)}</b>\n` +
              `Izoh kodi: <code>${reqRow.reference_code}</code>\n\n` +
              `To'lovni amalga oshirgach, chek rasmini (yoki PDF) shu chatga yuboring.`,
          });
          return NextResponse.json({ ok: true });
        }
      }

      await sendTelegramMessage("payment", chatId, {
        text: `💳 <b>NOMA To'lov Boti</b>\n\nBuyruqlar:\n• /holat — Arizalar va obuna holati\n• /murojaat — Yordam va nizo\n• /yordam — Yo'riqnoma`,
      });
    } else if (text === "/holat") {
      await sendTelegramMessage("payment", chatId, {
        text: "📊 So'nggi to'lov arizalaringiz va faol obuna muddatingiz shu yerda ko'rsatiladi.",
      });
    } else if (text === "/yordam") {
      await sendTelegramMessage("payment", chatId, {
        text: "ℹ️ To'lov chekini rasm (JPG/PNG) yoki PDF (≤ 10 MB) ko'rinishida yuboring.",
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    logEvent("error", "payment_webhook_error", {
      bot: "payment",
      latency_ms: Date.now() - startedAt,
      error: err instanceof Error ? err.message : UZ_MESSAGES.common.tempError,
    });
    const retryable = err instanceof Error && err.message === "TELEGRAM_IDEMPOTENCY_UNAVAILABLE";
    return NextResponse.json({ ok: false }, { status: retryable ? 503 : 200 });
  }
}

export async function GET(req: NextRequest) {
  if (!verifyCronSecret(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    bot: "payment",
    username: TELEGRAM_CONFIG.paymentBotUsername,
    status: "active",
  });
}
