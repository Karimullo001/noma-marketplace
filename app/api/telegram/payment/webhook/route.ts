import { NextRequest, NextResponse } from "next/server";
import { TELEGRAM_CONFIG, getAdminChatIds, isAdminChatId, verifyBotWebhookSecret, verifyCronSecret } from "@/lib/telegram/config";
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
import { formatPrice } from "@/lib/utils";
import type { TelegramMessage, TelegramUpdate } from "@/lib/telegram/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  let updateId: number | undefined;
  try {
    if (!verifyBotWebhookSecret("payment", req.headers.get("x-telegram-bot-api-secret-token"))) {
      return completeProcessedResponse("payment", updateId, NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    }

    const update: TelegramUpdate | null = await req.json().catch(() => null);
    if (!update || !Number.isSafeInteger(update.update_id) || update.update_id < 0) {
      return NextResponse.json({ error: "Invalid update ID" }, { status: 400 });
    }
    if (!(await claimProcessedUpdate("payment", update.update_id))) {
      return NextResponse.json({ ok: true, duplicate: true });
    }
    updateId = update.update_id;

    // Marketplace bots handle personal account and order data only in private chats.
    const incoming = update.callback_query?.message ?? update.message;
    const sender = update.callback_query?.from ?? update.message?.from;
    if (!incoming || incoming.chat?.type !== "private" || !sender || String(incoming.chat.id) !== String(sender.id)) {
      if (update.callback_query) await answerTelegramCallbackQuery("payment", update.callback_query.id);
      return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: true, ignored: true }));
    }

    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = cb.message?.chat.id ?? cb.from.id;
      if (!(await claimCallbackTap("payment", updateId, chatId, cb.message?.message_id, cb.data))) {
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
        const originalText = cb.message?.caption || cb.message?.text;
        if (cb.message?.message_id && originalText) {
          await editTelegramMessageText(
            "payment",
            chatId,
            cb.message.message_id,
            escapeHtml(originalText) + `\n\n✅ <b>TASDIQLANDI</b> (${cb.from.id})`,
            { inline_keyboard: [] },
            "HTML",
            Boolean(cb.message.caption)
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

    if (message.photo?.length || message.document) {
      await handleReceipt(message, sender.id);
    } else if (text.startsWith("/start")) {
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
              `To'lovni amalga oshirgach, chek rasmini (yoki PDF) shu chatga yuboring. Izohiga yuqoridagi kodni yozing.`,
          });
          return completeProcessedResponse("payment", updateId, NextResponse.json({ ok: true }));
        }
      }

      await sendTelegramMessage("payment", chatId, {
        text: `💳 <b>NOMA To'lov Boti</b>\n\nBuyruqlar:\n• /holat — Arizalar va obuna holati\n• /murojaat — Yordam va nizo\n• /yordam — Yo'riqnoma`,
      });
    } else if (text === "/holat") {
      const admin = createAdminSupabaseClient();
      if (!admin) throw new Error("Supabase admin client is not configured");
      const { data: payments, error } = await admin.from("payment_requests")
        .select("reference_code, status").eq("telegram_id", String(sender.id))
        .order("created_at", { ascending: false }).limit(5);
      if (error) throw new Error("Payment status could not be loaded");

      const statusLabels: Record<string, string> = {
        pending: "Chek kutilmoqda", submitted: "Tekshiruvda", late_submitted: "Tekshiruvda",
        approved: "Tasdiqlangan", rejected: "Rad etilgan", expired: "Muddati tugagan",
        superseded: "Yangilangan", revoked: "Bekor qilingan", refunded: "Qaytarilgan",
      };
      const entries = payments?.map((payment) =>
        `• <code>${escapeHtml(payment.reference_code)}</code> — ${statusLabels[payment.status] || "Noma'lum"}`
      );
      await sendTelegramMessage("payment", chatId, {
        text: entries?.length ? ["So'nggi to'lov so'rovlari", ...entries].join("\n") : "To'lov so'rovlari topilmadi.",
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
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

async function handleReceipt(message: TelegramMessage, telegramId: number) {
  const photo = message.photo?.at(-1);
  const file = photo ?? message.document;
  const allowedMimeTypes = ["application/pdf", "image/jpeg", "image/png"];
  if (
    !file?.file_id || !file.file_unique_id ||
    (file.file_size ?? 0) > 10 * 1024 * 1024 ||
    (!photo && !allowedMimeTypes.includes(message.document?.mime_type || ""))
  ) {
    await sendTelegramMessage("payment", message.chat.id, { text: "Chekni 10 MB gacha bo'lgan JPG, PNG yoki PDF shaklida yuboring." });
    return;
  }

  const admin = createAdminSupabaseClient();
  const adminChatIds = getAdminChatIds();
  if (!admin || !adminChatIds.length) throw new Error("Payment review is not configured");

  const { data, error } = await admin.rpc("submit_payment_receipt", {
    p_telegram_id: String(telegramId),
    p_reference_code: message.caption?.toUpperCase().match(/\bNM-[A-Z2-9]{5}\b/)?.[0] ?? null,
    p_file_id: file.file_id,
    p_file_unique_id: file.file_unique_id,
    p_file_type: photo ? "photo" : "document",
    p_admin_chat_ids: adminChatIds,
  });
  if (error || !data) throw new Error("Payment receipt could not be saved");

  if (data.status === "reference_required") {
    await sendTelegramMessage("payment", message.chat.id, {
      text: "Bir nechta to'lov so'rovingiz bor. Chek izohiga NM- bilan boshlanadigan kodni yozing.",
    });
  } else if (data.status === "not_found") {
    await sendTelegramMessage("payment", message.chat.id, {
      text: "Chek uchun ochiq to'lov so'rovi topilmadi. Havoladagi izoh kodini tekshiring.",
    });
  } else if (data.status === "duplicate_file") {
    await sendTelegramMessage("payment", message.chat.id, { text: "Bu chek avval yuborilgan." });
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
