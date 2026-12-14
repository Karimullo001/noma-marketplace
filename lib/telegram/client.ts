import { getBotToken, type BotType } from "./config";
import type { OutboxPayload, InlineKeyboardMarkup } from "./types";

interface TelegramApiResponse<T = unknown> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: {
    retry_after?: number;
    migrate_to_chat_id?: number;
  };
}

const TELEGRAM_TIMEOUT_MS = 8000;

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Sends a message via Telegram Bot API with 8s timeout and plain-text fallback on HTML parse errors.
 */
export async function sendTelegramMessage(
  botType: BotType,
  chatId: string | number,
  payload: OutboxPayload
): Promise<TelegramApiResponse> {
  const token = getBotToken(botType);
  if (!token) {
    return { ok: false, description: `${botType} bot token is not configured.` };
  }

  const media = payload.media;
  const method = media ? (media.type === "photo" ? "sendPhoto" : "sendDocument") : "sendMessage";
  const url = `https://api.telegram.org/bot${token}/${method}`;
  const body = {
    chat_id: chatId,
    ...(media ? { [media.type]: media.file_id, caption: payload.text } : { text: payload.text }),
    parse_mode: payload.parse_mode || "HTML",
    reply_markup: payload.reply_markup,
    disable_web_page_preview: payload.disable_web_page_preview,
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });

    const data: TelegramApiResponse = await res.json();

    // Fallback to plain text if Telegram rejects HTML/Markdown entity parsing
    if (!data.ok && data.error_code === 400 && data.description?.toLowerCase().includes("parse entities")) {
      const plainText = payload.text.replace(/<[^>]+>/g, "");
      const retryRes = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          ...(media ? { [media.type]: media.file_id, caption: plainText } : { text: plainText }),
          reply_markup: payload.reply_markup,
          disable_web_page_preview: payload.disable_web_page_preview,
        }),
        signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
      });
      return await retryRes.json();
    }

    return data;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Network error";
    return { ok: false, description: message };
  }
}

/**
 * Answers a Telegram callback query (removes loading state on button tap).
 */
export async function answerTelegramCallbackQuery(
  botType: BotType,
  callbackQueryId: string,
  text?: string,
  showAlert: boolean = false
): Promise<TelegramApiResponse> {
  const token = getBotToken(botType);
  if (!token) return { ok: false, description: "Bot not configured" };

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        text,
        show_alert: showAlert,
      }),
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });
    return await res.json();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error";
    return { ok: false, description: message };
  }
}

/**
 * Edits an existing message in a Telegram chat (e.g. after button action).
 */
export async function editTelegramMessageText(
  botType: BotType,
  chatId: string | number,
  messageId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup,
  parseMode: "HTML" | "Markdown" = "HTML",
  isCaption = false
): Promise<TelegramApiResponse> {
  const token = getBotToken(botType);
  if (!token) return { ok: false, description: "Bot not configured" };

  try {
    const method = isCaption ? "editMessageCaption" : "editMessageText";
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: messageId,
        [isCaption ? "caption" : "text"]: text,
        parse_mode: parseMode,
        reply_markup: replyMarkup,
      }),
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });
    return await res.json();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error";
    return { ok: false, description: message };
  }
}
