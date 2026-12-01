import crypto from "crypto";

const adminChatIds = (process.env.ADMIN_CHAT_IDS || process.env.TELEGRAM_ADMIN_CHAT_ID || "")
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);

/**
 * NOMA Telegram Bots Configuration
 * Read credentials strictly from environment variables.
 */

export const TELEGRAM_CONFIG = {
  // Bot Tokens
  customerBotToken: process.env.TELEGRAM_CUSTOMER_BOT_TOKEN || "",
  sellerBotToken: process.env.TELEGRAM_SELLER_BOT_TOKEN || "",
  adminBotToken: process.env.TELEGRAM_ADMIN_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || "",
  paymentBotToken: process.env.TELEGRAM_PAYMENT_BOT_TOKEN || "",

  // Bot Usernames
  customerBotUsername: "noma_marketbot",
  sellerBotUsername: "noma_sotuvchibot",
  adminBotUsername: "nomaadmin_bot",
  paymentBotUsername: process.env.TELEGRAM_PAYMENT_BOT_USERNAME || "noma_tolovbot",

  // Admin Chat IDs (strictly protected, supports multiple admins)
  adminChatId: adminChatIds[0] || "",
  adminChatIds,

  // Webhook secrets for request verification (per-bot with shared fallback)
  webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || "",
  customerWebhookSecret: process.env.TELEGRAM_CUSTOMER_WEBHOOK_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || "",
  sellerWebhookSecret: process.env.TELEGRAM_SELLER_WEBHOOK_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || "",
  adminWebhookSecret: process.env.TELEGRAM_ADMIN_WEBHOOK_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || "",
  paymentWebhookSecret: process.env.TELEGRAM_PAYMENT_WEBHOOK_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || "",

  // Base Site URL — prefer explicit, then Vercel auto, then localhost
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000"),
} as const;

export type BotType = "customer" | "seller" | "admin" | "payment";

export function getBotToken(botType: BotType): string {
  switch (botType) {
    case "customer":
      return TELEGRAM_CONFIG.customerBotToken;
    case "seller":
      return TELEGRAM_CONFIG.sellerBotToken;
    case "admin":
      return TELEGRAM_CONFIG.adminBotToken;
    case "payment":
      return TELEGRAM_CONFIG.paymentBotToken;
    default:
      return "";
  }
}

export function isBotConfigured(botType: BotType): boolean {
  return Boolean(getBotToken(botType));
}

export function getAdminChatIds(): string[] {
  return [...TELEGRAM_CONFIG.adminChatIds];
}

export function isAdminChatId(chatId?: string | number | null): boolean {
  if (!chatId) return false;
  const str = chatId.toString().trim();
  return TELEGRAM_CONFIG.adminChatIds.includes(str);
}

export function getBotWebhookSecret(botType: BotType): string {
  switch (botType) {
    case "customer":
      return TELEGRAM_CONFIG.customerWebhookSecret;
    case "seller":
      return TELEGRAM_CONFIG.sellerWebhookSecret;
    case "admin":
      return TELEGRAM_CONFIG.adminWebhookSecret;
    case "payment":
      return TELEGRAM_CONFIG.paymentWebhookSecret;
    default:
      return "";
  }
}

export function verifyBotWebhookSecret(botType: BotType, headerValue: string | null): boolean {
  const expected = getBotWebhookSecret(botType);
  if (!expected) {
    // Require secret in production; allow only if explicitly unset in non-production
    return process.env.NODE_ENV !== "production";
  }
  if (!headerValue) return false;
  const actualBuffer = Buffer.from(headerValue, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

export function verifyCronSecret(authHeader: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  if (!authHeader) return false;
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : authHeader.trim();
  return token === secret;
}
