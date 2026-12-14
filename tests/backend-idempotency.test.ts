import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as checkout } from "@/app/api/xaridor/checkout/route";
import { dispatchOutboxItem } from "@/lib/telegram/outbox";

const { rpc, from, notify, notifyStatus, send } = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  notify: vi.fn(),
  notifyStatus: vi.fn(),
  send: vi.fn(),
}));

vi.mock("@/lib/auth/guards", () => ({
  requireRole: async () => ({ ok: true, ctx: { userId: "customer" } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({ rpc, from }),
}));
vi.mock("@/lib/telegram/events", () => ({ notifyOrderCreated: notify, notifyOrderStatusChanged: notifyStatus }));
vi.mock("@/lib/telegram/client", () => ({ sendTelegramMessage: send }));

function checkoutRequest() {
  return new Request("http://localhost/api/xaridor/checkout", {
    method: "POST",
    headers: { "X-Idempotency-Key": "checkout-attempt" },
    body: JSON.stringify({
      customer_name: "Test Buyer",
      customer_phone: "+998901234567",
      delivery_address: "Test address",
      payment_method: "card_on_delivery",
      fulfillment_type: "pickup",
      offer_accepted: true,
    }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  notifyStatus.mockResolvedValue(undefined);
});

describe("checkout retries", () => {
  it("lets the database replay a parallel card checkout and requeues the same order for durable deduplication", async () => {
    const result = { success: true, orders: [{ id: "order" }] };
    rpc.mockResolvedValueOnce({ data: { result, replayed: false } })
      .mockResolvedValueOnce({ data: { result, replayed: true } });
    const responses = await Promise.all([checkout(checkoutRequest()), checkout(checkoutRequest())]);
    expect(responses.map((response) => response.status)).toEqual([201, 200]);
    expect(await Promise.all(responses.map((response) => response.json()))).toEqual([result, result]);
    expect(rpc).toHaveBeenCalledWith("checkout_marketplace_order", expect.objectContaining({
      p_customer_id: "customer", p_idempotency_key: "checkout-attempt", p_payment_method: "card_on_delivery",
    }));
    expect(notify.mock.calls).toEqual([["order"], ["order"]]);
    expect(from).not.toHaveBeenCalled();
  });
});

describe("Telegram outbox", () => {
  it("skips sending when another worker already holds the row", async () => {
    rpc.mockResolvedValue({ data: [] });
    send.mockResolvedValue({ ok: true });
    expect(await dispatchOutboxItem("item")).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("seller order updates", () => {
  it("does not dispatch a notification for a successful no-op replay", async () => {
    const { PATCH } = await import("@/app/api/sotuvchi/orders/[id]/route");
    rpc.mockResolvedValue({ data: { success: true, status: "accepted", changed: false } });
    const response = await PATCH(new Request("http://localhost/api/sotuvchi/orders/order", {
      method: "PATCH", body: JSON.stringify({ status: "accepted" }),
    }), { params: { id: "order" } });
    expect(response.status).toBe(200);
    expect(notifyStatus).not.toHaveBeenCalled();
  });
});

it("stops retrying an unavailable admin chat without unlinking the user's other bots", async () => {
  rpc.mockResolvedValue({ data: [{ id: "item", bot_type: "admin", chat_id: "999", payload: { text: "test" }, attempts: 1, max_attempts: 5, locked_until: new Date(Date.now() + 60000).toISOString() }] });
  const update = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnThis() });
  from.mockReturnValue({ update });
  send.mockResolvedValue({ ok: false, error_code: 400, description: "Bad Request: chat not found" });
  await dispatchOutboxItem("item");
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: "dead", locked_until: null }));
  expect(from).not.toHaveBeenCalledWith("profiles");
});
