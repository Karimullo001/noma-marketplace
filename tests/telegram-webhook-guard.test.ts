import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/telegram/config", () => ({
  TELEGRAM_CONFIG: { siteUrl: "https://example.invalid" },
  verifyBotWebhookSecret: vi.fn(() => true),
  verifyCronSecret: vi.fn(() => false),
  isAdminChatId: vi.fn(() => true),
}));
vi.mock("@/lib/idempotency", () => ({
  claimProcessedUpdate: vi.fn(async () => true),
  failProcessedUpdate: vi.fn(async () => {}),
  completeProcessedResponse: vi.fn(async (_bot, _id, response) => response),
}));
vi.mock("@/lib/telegram/client", () => ({
  sendTelegramMessage: vi.fn(async () => ({ ok: true })),
  answerTelegramCallbackQuery: vi.fn(async () => ({ ok: true })),
  editTelegramMessageText: vi.fn(async () => ({ ok: true })),
}));
import { claimProcessedUpdate } from "@/lib/idempotency";
import { sendTelegramMessage } from "@/lib/telegram/client";
import { POST as customer } from "@/app/api/telegram/customer/webhook/route";
import { POST as seller } from "@/app/api/telegram/seller/webhook/route";
import { POST as admin } from "@/app/api/telegram/admin/webhook/route";
import { POST as payment } from "@/app/api/telegram/payment/webhook/route";

function request(body: unknown) {
  return new NextRequest("http://localhost/api/telegram/webhook", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe.each([["customer", customer], ["seller", seller], ["admin", admin], ["payment", payment]] as const)("%s webhook", (_name, post) => {
  beforeEach(() => vi.clearAllMocks());
  it("rejects missing update ID before claiming", async () => {
    expect((await post(request({}))).status).toBe(400);
    expect(claimProcessedUpdate).not.toHaveBeenCalled();
  });
  it("rejects null and malformed JSON without claiming", async () => {
    expect((await post(request(null))).status).toBe(400);
    const invalid = new NextRequest("http://localhost/api/telegram/webhook", {
      method: "POST", body: "{",
    });
    expect((await post(invalid)).status).toBe(400);
    expect(claimProcessedUpdate).not.toHaveBeenCalled();
  });
  it("ignores group chats without exposing account data", async () => {
    const result = await post(request({ update_id: 1, message: { chat: { id: -123, type: "group" }, from: { id: 123 }, text: "/start" } }));
    expect(await result.json()).toMatchObject({ ignored: true });
    expect(sendTelegramMessage).not.toHaveBeenCalled();
  });
  it("ignores mismatched private sender and chat IDs", async () => {
    const result = await post(request({ update_id: 2, message: { chat: { id: 456, type: "private" }, from: { id: 123 }, text: "/start" } }));
    expect(await result.json()).toMatchObject({ ignored: true });
    expect(sendTelegramMessage).not.toHaveBeenCalled();
  });
});
