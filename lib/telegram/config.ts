/**
 * NOMA Telegram Bots Configuration
 * Read credentials strictly from environment variables.
 */

const configuredAdminChatIds = Array.from(
  new Set(
    (process.env.ADMIN_CHAT_IDS || process.env.TELEGRAM_ADMIN_CHAT_ID || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
  )
);

const isPreview = process.env.VERCEL_ENV === "preview" || process.env.VERCEL_TARGET_ENV === "staging";

function botUsername(configured: string | undefined, defaultUsername: string): string {
  const username = configured?.trim().replace(/^@/, "");
  return username && /^[A-Za-z0-9_]+$/.test(username) ? username : isPreview ? "" : defaultUsername;
}

export const TELEGRAM_CONFIG = {
  // Bot Tokens
  customerBotToken: process.env.TELEGRAM_CUSTOMER_BOT_TOKEN || "",
  sellerBotToken: process.env.TELEGRAM_SELLER_BOT_TOKEN || "",
  adminBotToken: process.env.TELEGRAM_ADMIN_BOT_TOKEN || "",
  paymentBotToken: process.env.TELEGRAM_PAYMENT_BOT_TOKEN || "",

  // Bot Usernames
  customerBotUsername: botUsername(process.env.TELEGRAM_CUSTOMER_BOT_USERNAME, "noma_marketbot"),
  sellerBotUsername: botUsername(process.env.TELEGRAM_SELLER_BOT_USERNAME, "noma_sotuvchibot"),
  adminBotUsername: botUsername(process.env.TELEGRAM_ADMIN_BOT_USERNAME, "nomaadmin_bot"),
  paymentBotUsername: botUsername(process.env.TELEGRAM_PAYMENT_BOT_USERNAME, "noma_tolovbot"),

  // Admin identities come from deployment configuration; never use source defaults.
  adminChatId: configuredAdminChatIds[0] || "",
  adminChatIds: configuredAdminChatIds,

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
  if (chatId === undefined || chatId === null) return false;
  const str = chatId.toString().trim();
  return Boolean(str && TELEGRAM_CONFIG.adminChatIds.includes(str));
}

/** Maps only the explicitly allowlisted Telegram administrator IDs to their platform profiles. */
export function getAdminEmailForTelegramId(chatId?: string | number | null): string | null {
  if (!isAdminChatId(chatId)) return null;
  const telegramId = String(chatId).trim();

  // Prefer an explicit per-ID mapping when it is valid JSON.
  const raw = process.env.ADMIN_TELEGRAM_EMAIL_MAP;
  if (raw) {
    try {
      const mapping = JSON.parse(raw) as Record<string, unknown>;
      const email = mapping[telegramId];
      if (typeof email === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
        return email.trim().toLowerCase();
      }
    } catch {
      // Fall back to the ordered administrator email list below.
    }
  }

  // Backward-compatible mapping: ADMIN_EMAILS[0] belongs to the first
  // allowlisted Telegram ID. Further allowlisted IDs get an internal-only
  // Supabase identity; no email verification or Google login is involved.
  const index = TELEGRAM_CONFIG.adminChatIds.indexOf(telegramId);
  if (index < 0) return null;
  const configuredEmails = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  const configuredEmail = configuredEmails[index];
  if (configuredEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(configuredEmail)) {
    return configuredEmail;
  }
  return `telegram-admin-${telegramId}@admins.noma.local`;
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
  return Boolean(headerValue && headerValue === expected);
}

export function verifyCronSecret(authHeader: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  if (!authHeader) return false;
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : authHeader.trim();
  return token === secret;
}
