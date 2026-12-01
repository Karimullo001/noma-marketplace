import { describe, it, expect, beforeEach } from "vitest";
import crypto from "node:crypto";
import {
  validateTelegramWebAppData,
  generateTelegramLinkCode,
  hashTelegramLinkCode,
  getTelegramLinkPrefix,
} from "@/lib/telegram/crypto";
import { TELEGRAM_CONFIG, isAdminChatId } from "@/lib/telegram/config";

describe("Telegram WebApp HMAC Validation", () => {
  const testBotToken = process.env.TELEGRAM_CUSTOMER_BOT_TOKEN || "1234567890:ABCdefGHIjklMNOpqrsTUVwxyz1234567";

  // Helper to generate a valid WebApp initData string
  function createTestInitData(params: Record<string, string>, botToken: string) {
    const dataCheckString = Object.keys(params)
      .sort()
      .map((k) => `${k}=${params[k]}`)
      .join("\n");

    const secretKey = crypto
      .createHmac("sha256", "WebAppData")
      .update(botToken)
      .digest();

    const hash = crypto
      .createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest("hex");

    const searchParams = new URLSearchParams(params);
    searchParams.set("hash", hash);
    return searchParams.toString();
  }

  it("validates authentic Telegram WebApp initData signature", () => {
    const now = Math.floor(Date.now() / 1000);
    const userJson = JSON.stringify({
      id: 123456789,
      first_name: "Ali",
      last_name: "Valiyev",
      username: "alivaliyev",
    });

    const initData = createTestInitData(
      {
        query_id: "AAG7r40fAAAAALuvjR8_test",
        user: userJson,
        auth_date: now.toString(),
      },
      testBotToken
    );

    const result = validateTelegramWebAppData(initData, testBotToken);
    expect(result.valid).toBe(true);
    expect(result.user?.id).toBe(123456789);
    expect(result.user?.username).toBe("alivaliyev");
    expect(result.user?.first_name).toBe("Ali");
  });

  it("rejects tampered WebApp initData signature", () => {
    const now = Math.floor(Date.now() / 1000);
    const initData = createTestInitData(
      {
        query_id: "test",
        auth_date: now.toString(),
      },
      testBotToken
    );

    // Tamper with data after generating hash
    const tampered = initData.replace("query_id=test", "query_id=hacked");
    const result = validateTelegramWebAppData(tampered, testBotToken);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/signature/i);
  });

  it("rejects initData older than the five-minute freshness window", () => {
    const expiredTimestamp = Math.floor(Date.now() / 1000) - 25 * 3600;
    const initData = createTestInitData(
      {
        query_id: "test",
        auth_date: expiredTimestamp.toString(),
      },
      testBotToken
    );

    const result = validateTelegramWebAppData(initData, testBotToken);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/expired/i);
  });

  it("rejects future-dated initData", () => {
    const futureTimestamp = Math.floor(Date.now() / 1000) + 60;
    const initData = createTestInitData(
      {
        query_id: "future",
        auth_date: futureTimestamp.toString(),
      },
      testBotToken
    );

    const result = validateTelegramWebAppData(initData, testBotToken);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/future/i);
  });

  it("rejects initData outside the configured five-minute window", () => {
    const oldTimestamp = Math.floor(Date.now() / 1000) - 301;
    const initData = createTestInitData(
      {
        query_id: "expired",
        auth_date: oldTimestamp.toString(),
      },
      testBotToken
    );

    const result = validateTelegramWebAppData(initData, testBotToken);
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/expired/i);
  });

  it("rejects empty or malformed initData", () => {
    expect(validateTelegramWebAppData("", testBotToken).valid).toBe(false);
    expect(validateTelegramWebAppData("just_a_string_without_hash", testBotToken).valid).toBe(false);
  });
});

describe("Seller Telegram One-Time Link Code", () => {\n  beforeEach(() => {\n    process.env.CODE_HASH_PEPPER = "unit-test-telegram-link-pepper-at-least-32-characters";\n  });
  it("generates unique cryptographically secure link codes with 10-minute expiry", () => {
    const c1 = generateTelegramLinkCode();
    const c2 = generateTelegramLinkCode();

    expect(c1.plaintextCode).toMatch(/^LINK-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(c2.plaintextCode).toMatch(/^LINK-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(c1.plaintextCode).not.toBe(c2.plaintextCode);

    // Expiry verification (~10 min ahead)
    const diffSeconds = (c1.expiresAt.getTime() - Date.now()) / 1000;
    expect(diffSeconds).toBeGreaterThan(580);
    expect(diffSeconds).toBeLessThan(610);
  });

  it("hashes codes deterministically with normalization and hides plaintext", () => {
    const code = "NOMA-TG-7K4M-9P2X";
    const h1 = hashTelegramLinkCode(code);
    const h2 = hashTelegramLinkCode("  noma-tg-7k4m-9p2x  ");

    expect(h1).toBe(h2);
    expect(h1).not.toBe(code);
    expect(h1.length).toBe(64); // SHA-256 hex length
  });

  it("masks codes properly for logs and audits", () => {
    const code = "LINK-7K4M-9P2X";
    expect(getTelegramLinkPrefix(code)).toBe("LINK-7K4M-****");
  });
});

describe("Admin Chat Guard & Config", () => {
  it("uses configured admin IDs only and has no source-code fallback", () => {
    const configured = (process.env.ADMIN_CHAT_IDS || process.env.TELEGRAM_ADMIN_CHAT_ID || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    expect(TELEGRAM_CONFIG.adminChatIds).toEqual(configured);
    expect(TELEGRAM_CONFIG.adminChatId).toBe(configured[0] || "");
  });

  it("rejects IDs that are not in the configured allow-list", () => {
    const attackerChatId = "999999999999";
    expect(isAdminChatId(attackerChatId)).toBe(false);
    if (TELEGRAM_CONFIG.adminChatIds.length > 0) {
      expect(isAdminChatId(TELEGRAM_CONFIG.adminChatIds[0])).toBe(true);
    } else {
      expect(isAdminChatId("7121005635")).toBe(false);
    }
  });
});
