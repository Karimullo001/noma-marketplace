import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { send, from, rpc, signOut, isAdmin } = vi.hoisted(() => ({
  send: vi.fn(), from: vi.fn(), rpc: vi.fn(), signOut: vi.fn().mockResolvedValue({}), isAdmin: vi.fn(),
}));

vi.mock("@/lib/telegram/config", () => ({
  TELEGRAM_CONFIG: { siteUrl: "https://staging.example.invalid" },
  verifyBotWebhookSecret: () => true,
  isAdminChatId: isAdmin,
}));
vi.mock("@/lib/idempotency", () => ({
  claimProcessedUpdate: async () => true,
  failProcessedUpdate: vi.fn(),
  completeProcessedResponse: async (_bot: string, _id: number, response: Response) => response,
}));
vi.mock("@/lib/telegram/client", () => ({
  sendTelegramMessage: send,
  answerTelegramCallbackQuery: vi.fn(),
  editTelegramMessageText: vi.fn(),
  escapeHtml: (text: string) => text,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({ from, rpc, auth: { admin: { signOut } } }),
}));
vi.mock("@/lib/telegram/crypto", () => ({ hashTelegramLinkCode: () => "synthetic-hash" }));
vi.mock("@/lib/telegram/outbox", () => ({ enqueueTelegramNotification: vi.fn() }));

import { POST as customer } from "@/app/api/telegram/customer/webhook/route";
import { POST as seller } from "@/app/api/telegram/seller/webhook/route";
import { POST as admin } from "@/app/api/telegram/admin/webhook/route";

function message(text: string) {
  return new NextRequest("https://staging.example.invalid/api/telegram/webhook", {
    method: "POST",
    body: JSON.stringify({
      update_id: 44, message: {
        message_id: 55,
        chat: { id: 123, type: "private" },
        from: { id: 123, first_name: "Test" },
        text,
      },
    }),
  });
}

function keyboard() {
  return send.mock.calls.at(-1)?.[2]?.reply_markup?.inline_keyboard?.flat();
}

beforeEach(() => {
  vi.clearAllMocks();
  isAdmin.mockReturnValue(true);
});

it("opens orders immediately through the customer sign-in when the account is new", async () => {
  from.mockReturnValue({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
  });
  expect((await customer(message("/buyurtmalar"))).status).toBe(200);
  expect(keyboard()).toContainEqual(expect.objectContaining({
    web_app: { url: "https://staging.example.invalid/xaridor/tg?open=orders" },
  }));
});

it("does not list orders for a suspended customer", async () => {
  from.mockReturnValue({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "blocked", is_suspended: true } }) }) }),
  });
  expect((await customer(message("/buyurtmalar"))).status).toBe(200);
  expect(from).not.toHaveBeenCalledWith("orders");
  expect(send).toHaveBeenCalledWith("customer", 123, expect.objectContaining({ text: expect.stringContaining("bloklangan") }));
});

it("describes disabling bot notifications without claiming to close the web session", async () => {
  from.mockReturnValue({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "buyer" } }) }) }),
    update: () => ({ eq: async () => ({ error: null }) }),
  });
  expect((await customer(message("/chiqish"))).status).toBe(200);
  expect(signOut).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledWith("customer", 123, expect.objectContaining({ text: expect.stringContaining("xabarnomalari") }));
});

it("opens the seller Mini App directly after a successful bot link", async () => {
  rpc.mockResolvedValue({ data: { success: true, full_name: "Tester" } });
  expect((await seller(message("/start sample-code"))).status).toBe(200);
  expect(keyboard()).toContainEqual(expect.objectContaining({
    web_app: { url: "https://staging.example.invalid/sotuvchi/tg" },
  }));
});

it("opens the admin Mini App directly from the panel command", async () => {
  expect((await admin(message("/panel"))).status).toBe(200);
  expect(keyboard()).toContainEqual(expect.objectContaining({
    web_app: { url: "https://staging.example.invalid/admin/tg" },
  }));
});

it("does not report inventory to a suspended seller", async () => {
  const profile = { id: "seller", role: "seller", is_suspended: true, store: { id: "test-store" } };
  from.mockReturnValue({
    select: () => ({ eq: () => ({
      maybeSingle: async () => ({ data: profile }),
      single: async () => ({ data: profile }),
    }) }),
  });
  expect((await seller(message("/ombor"))).status).toBe(200);
  expect(from).not.toHaveBeenCalledWith("product_variants");
  expect(send).toHaveBeenCalledWith("seller", 123, expect.objectContaining({ text: expect.stringContaining("bloklangan") }));
});

it("lets a buyer open a support request from the authenticated profile", async () => {
  expect((await customer(message("/yordam"))).status).toBe(200);
  expect(keyboard()).toContainEqual(expect.objectContaining({
    web_app: { url: "https://staging.example.invalid/xaridor/tg?open=profile" },
  }));
});

it("opens the seller Mini App from the help message", async () => {
  expect((await seller(message("/yordam"))).status).toBe(200);
  expect(keyboard()).toContainEqual(expect.objectContaining({
    web_app: { url: "https://staging.example.invalid/sotuvchi/tg" },
  }));
});

it.each([["/buyurtmalar", "orders"], ["/tahlil", "analytics"]])(
  "opens the seller section for %s only after finding a linked shop",
  async (command, section) => {
    const lookup = vi.fn().mockResolvedValue({ data: { role: "seller", full_name: "Fixture", store: { name: "Fixture Store" } } });
    from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: lookup }) }) });
    expect((await seller(message(command))).status).toBe(200);
    expect(keyboard()).toContainEqual(expect.objectContaining({
      web_app: { url: `https://staging.example.invalid/sotuvchi/tg?open=${section}` },
    }));
    lookup.mockResolvedValue({ data: { role: "seller", store: null } });
    expect((await seller(message(command))).status).toBe(200);
    expect(keyboard()).toBeUndefined();
  },
);

it("offers the protected subscription queue only to permitted admin chats", async () => {
  isAdmin.mockReturnValue(false);
  expect((await admin(message("/obunalar"))).status).toBe(200);
  expect(send).not.toHaveBeenCalled();
  isAdmin.mockReturnValue(true);
  expect((await admin(message("/obunalar"))).status).toBe(200);
  expect(keyboard()).toContainEqual(expect.objectContaining({
    web_app: { url: "https://staging.example.invalid/admin/tg?open=subscriptions" },
  }));
});

it.each(["suspend_store", "ask_suspend_store"])("asks before suspending a store from %s", async prefix => {
  const { editTelegramMessageText } = await import("@/lib/telegram/client");
  rpc.mockResolvedValueOnce({ data: true });
  const req = new NextRequest("https://staging.example.invalid/api/telegram/admin/webhook", {
    method: "POST", body: JSON.stringify({ update_id: 98, callback_query: {
      id: "test", data: `${prefix}:shop`, from: {id: 123},
      message: {message_id: 82, chat: {id: 123, type: "private"}, text: "Shop"},
    }}),
  });
  expect((await admin(req)).status).toBe(200);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(editTelegramMessageText).toHaveBeenCalledWith("admin",123,82,expect.any(String),{
    inline_keyboard: [[expect.objectContaining({callback_data: "confirm_suspend_store:shop"}),expect.objectContaining({callback_data: "cancel_action"})]],
  });
});
