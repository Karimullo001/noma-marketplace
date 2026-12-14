import { afterEach, expect, it, vi } from "vitest";
import { isTelegramConfigured } from "@/lib/config";
import { sendSellerCodeToAdminTelegram } from "@/lib/telegram/bot";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const payload = {
  applicantName: "Test Seller", applicantEmail: "seller@example.invalid",
  code: "SYNTHETIC", expiresAtIso: "2026-12-07T10:00:00Z",
};

it("uses the dedicated admin bot and explicitly configured recipients", async () => {
  vi.stubEnv("TELEGRAM_ADMIN_BOT_TOKEN", "synthetic-token");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "");
  vi.stubEnv("ADMIN_CHAT_IDS", "710");
  vi.stubEnv("TELEGRAM_ADMIN_CHAT_ID", "");
  const mockFetch = vi.fn().mockResolvedValue(Response.json({ ok: true }));
  vi.stubGlobal("fetch", mockFetch);
  expect(isTelegramConfigured()).toBe(true);
  expect(await sendSellerCodeToAdminTelegram(payload)).toEqual({ sent: true });
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it("reports a Telegram rejection as an undelivered invitation", async () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "synthetic-token");
  vi.stubEnv("TELEGRAM_ADMIN_CHAT_ID", "710");
  vi.stubEnv("ADMIN_CHAT_IDS", "");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: false }, { status: 403 })));
  expect(await sendSellerCodeToAdminTelegram(payload)).toMatchObject({ sent: false });
});
