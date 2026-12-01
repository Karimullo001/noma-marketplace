import crypto from "crypto";
import type { TelegramUser } from "./types";
import { TELEGRAM_CONFIG } from "./config";

/**
 * Validates Telegram Mini App WebApp initData string using HMAC-SHA256.
 * Spec: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function validateTelegramWebAppData(
  initData: string,
  botToken: string,
  maxAgeSeconds: number = 300 // Five-minute initData freshness window
): {
  valid: boolean;
  user?: TelegramUser;
  authDate?: number;
  queryId?: string;
  error?: string;
} {
  if (!initData || !botToken) {
    return { valid: false, error: "Missing initData or botToken" };
  }

  try {
    // Support both raw query string and URL-encoded variants
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) {
      return { valid: false, error: "Missing hash parameter" };
    }

    // Build data_check_string by sorting all keys alphabetically except 'hash'
    const pairs: string[] = [];
    params.forEach((value, key) => {
      if (key !== "hash") {
        pairs.push(`${key}=${value}`);
      }
    });
    pairs.sort();
    const dataCheckString = pairs.join("\n");

    // Secret key = HMAC_SHA256("WebAppData", botToken)
    const secretKey = crypto
      .createHmac("sha256", "WebAppData")
      .update(botToken)
      .digest();

    // Calculated hash = HMAC_SHA256(secretKey, dataCheckString)
    const calculatedHash = crypto
      .createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest("hex");

    // Timing-safe comparison to prevent timing attacks
    const hashBuffer = Buffer.from(hash, "utf-8");
    const calcBuffer = Buffer.from(calculatedHash, "utf-8");

    if (hashBuffer.length !== calcBuffer.length || !crypto.timingSafeEqual(hashBuffer, calcBuffer)) {
      return { valid: false, error: "Invalid cryptographic signature" };
    }

    // Check auth_date freshness
    const authDateStr = params.get("auth_date");
    const authDate = authDateStr ? Number(authDateStr) : 0;
    const now = Math.floor(Date.now() / 1000);

    if (!Number.isSafeInteger(authDate) || authDate <= 0) {
      return { valid: false, error: "Invalid auth_date" };
    }
    if (authDate > now + 30) {
      return { valid: false, error: "Authentication data is from the future" };
    }
    if (now - authDate > maxAgeSeconds) {
      return { valid: false, error: "Authentication data expired" };
    }

    // Parse user object
    let user: TelegramUser | undefined;
    const userStr = params.get("user");
    if (userStr) {
      user = JSON.parse(userStr);
    }

    return {
      valid: true,
      user,
      authDate,
      queryId: params.get("query_id") || undefined,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Validation exception";
    return { valid: false, error: message };
  }
}

/**
 * Validates initData against ALL configured bot tokens (customer, seller, admin).
 * Returns the first successful validation result, or the last error.
 * This handles cases where a user might open a Mini App via any bot.
 */
export function validateTelegramWebAppDataMultiToken(
  initData: string,
  preferredBotToken?: string,
  maxAgeSeconds: number = 300
): {
  valid: boolean;
  user?: TelegramUser;
  authDate?: number;
  queryId?: string;
  error?: string;
  matchedBot?: string;
} {
  if (!initData) {
    return { valid: false, error: "Missing initData" };
  }

  // Build ordered list: preferred token first, then all others (deduplicated)
  const tokenMap: Array<{ label: string; token: string }> = [];
  const seen = new Set<string>();

  if (preferredBotToken && preferredBotToken.length > 10) {
    tokenMap.push({ label: "preferred", token: preferredBotToken });
    seen.add(preferredBotToken);
  }

  const allTokens = [
    { label: "customer", token: TELEGRAM_CONFIG.customerBotToken },
    { label: "seller", token: TELEGRAM_CONFIG.sellerBotToken },
    { label: "admin", token: TELEGRAM_CONFIG.adminBotToken },
  ];

  for (const t of allTokens) {
    if (t.token && t.token.length > 10 && !seen.has(t.token)) {
      tokenMap.push(t);
      seen.add(t.token);
    }
  }

  if (tokenMap.length === 0) {
    return { valid: false, error: "No bot tokens configured" };
  }

  let lastError = "Invalid cryptographic signature";

  for (const { label, token } of tokenMap) {
    const result = validateTelegramWebAppData(initData, token, maxAgeSeconds);
    if (result.valid) {
      return { ...result, matchedBot: label };
    }
    lastError = result.error || lastError;
  }

  return { valid: false, error: lastError };
}

function getTelegramLinkPepper(): string {
  const pepper = process.env.CODE_HASH_PEPPER || process.env.INVITATION_PEPPER || "";
  if (pepper.length < 32) {
    throw new Error("CODE_HASH_PEPPER must be configured with at least 32 characters");
  }
  return pepper;
}

/**
 * Generates a one-time 10-minute linking code for connecting a Telegram account.
 * Plaintext code is shown to the user once; only HMAC-SHA256 hash is saved.
 */
export function generateTelegramLinkCode(): {
  plaintextCode: string;
  codeHash: string;
  codePrefix: string;
  expiresAt: Date;
} {
  const bytes = crypto.randomBytes(8);
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // Base32 unambiguous
  let codePart = "";
  for (let i = 0; i < bytes.length; i++) {
    codePart += alphabet[bytes[i] % alphabet.length];
  }
  const plaintextCode = `LINK-${codePart.slice(0, 4)}-${codePart.slice(4, 8)}`;

  const pepper = getTelegramLinkPepper();

  const codeHash = crypto
    .createHmac("sha256", pepper)
    .update(plaintextCode.trim().toUpperCase())
    .digest("hex");

  const codePrefix = `${plaintextCode.slice(0, 9)}****`;
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  return {
    plaintextCode,
    codeHash,
    codePrefix,
    expiresAt,
  };
}

export function hashTelegramLinkCode(plaintextCode: string): string {
  const pepper = getTelegramLinkPepper();

  return crypto
    .createHmac("sha256", pepper)
    .update(plaintextCode.trim().toUpperCase())
    .digest("hex");
}

export function getTelegramLinkPrefix(code: string): string {
  const clean = code.trim().toUpperCase();
  return `${clean.slice(0, Math.max(0, clean.length - 4))}****`;
}
