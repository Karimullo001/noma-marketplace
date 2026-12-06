import { NextRequest, NextResponse } from "next/server";
import { TELEGRAM_CONFIG, isAdminChatId, verifyBotWebhookSecret, verifyCronSecret } from "@/lib/telegram/config";
import {
  sendTelegramMessage,
  answerTelegramCallbackQuery,
  editTelegramMessageText,
} from "@/lib/telegram/client";
import { claimProcessedUpdate, failProcessedUpdate, completeProcessedResponse } from "@/lib/idempotency";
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
  let updateId: number | undefined;
  try {
    if (!verifyBotWebhookSecret("payment", req.headers.get("x-telegram-bot-api-secret-token"))) {
      return completeProcessedResponse("payment", updateId, NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    }

    const update: TelegramUpdate = await req.json();
    if (!Number.isSafeInteger(update.update_id) || update.update_id < 0) {
      return NextResponse.json({ error: "Invalid update ID" }, { status: 400 });
    }
    updateId = update.update_id;
    if (typeof update.update_id === "number") {
      const claimed = await claimProcessedUpdate("payment", update.update_id);
      if (!claimed) {
        return NextResponse.json({ ok: true, duplicate: true });
      }
    }

    // Marketplace bots handle personal account and order data only in private chats.
    const incoming = update.callback_query?.message ?? update.message;
    const sender = update.callback_query?.from ?? update.message?.from;
    if (!incoming || incoming.chat.type !== "private" || !sender || String(incoming.chat.id) !== String(sender.id)) {
      if (update.callback_query) await answerTelegramCallbackQuery("payment", update.callback_query.id);
      return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: true, ignored: true }));
    }

    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = cb.message?.chat.id ?? cb.from.id;
      if (!claimCallbackTap(chatId, cb.message?.message_id, cb.data)) {
        await answerTelegramCallbackQuery("payment", cb.id);
        return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: true, debounced: true }));
      }

      if (cb.data?.startsWith("pay_approve:")) {
        const reqId = cb.data.slice("pay_approve:".length);
        const admin = createAdminSupabaseClient();
        if (!admin) {
          throw new Error("Supabase admin client is not configured");
        }

        const adminTelegramId = String(cb.from.id);
        if (!isAdminChatId(adminTelegramId)) {
          await answerTelegramCallbackQuery("payment", cb.id, "Sizda to'lovni tasdiqlash ruxsati yo'q.", true);
          return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 }));
        }

        // Payment approval is restricted to the same two signed Telegram administrator IDs.
        // The approval RPC records the exact approving Telegram ID in its immutable event log.

        const { data: rpcRes, error: rpcError } = await admin.rpc("approve_payment_request", {
          p_request_id: reqId,
          p_admin_tg_id: adminTelegramId,
        });

        if (rpcError) {
          console.error("[Payment Webhook] Payment approval RPC failed:", rpcError);
          throw new Error("Payment approval could not be completed");
        }

        if (rpcRes?.already_decided) {
          await answerTelegramCallbackQuery(
            "payment",
            cb.id,
            `Allaqachon ko'rib chiqilgan (${rpcRes.decided_by})`,
            true
          );
          return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: true }));
        }

        if (rpcRes?.success !== true) {
          await answerTelegramCallbackQuery(
            "payment",
            cb.id,
            "To'lov tasdiqlanmadi. Ariza holatini tekshiring.",
            true
          );
          return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: false, error: "Approval rejected" }, { status: 409 }));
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
      } else {
        await answerTelegramCallbackQuery("payment", cb.id);
      }

      logEvent("info", "payment_callback_handled", {
        bot: "payment",
        update_id: update.update_id,
        user_hash: hashForLog(cb.from.id),
        latency_ms: Date.now() - startedAt,
      });
      return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: true }));
    }

    const message = update.message;
    if (!message) return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: true }));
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
            return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: true }));
          }

          await sendTelegramMessage("payment", chatId, {
            text: `💳 <b>To'lov so'rovi</b>\n\n` +
              `Tarif: <b>${reqRow.plan}</b>\n` +
              `Summa: <b>${formatPrice(reqRow.amount_uzs)}</b>\n` +
              `Izoh kodi: <code>${reqRow.reference_code}</code>\n\n` +
              `To'lovni amalga oshirgach, chek rasmini (yoki PDF) shu chatga yuboring.`,
          });
          return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: true }));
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

    return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: true }));
  } catch (err: unknown) {
    if (updateId !== undefined) await failProcessedUpdate("payment", updateId, err instanceof Error ? err.message : "Webhook handler failed");
    logEvent("error", "payment_webhook_error", {
      bot: "payment",
      latency_ms: Date.now() - startedAt,
      error: err instanceof Error ? err.message : UZ_MESSAGES.common.tempError,
    });
    return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: false }, { status: 503 }));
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
