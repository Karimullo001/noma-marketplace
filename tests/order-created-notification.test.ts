import { expect, it, vi } from "vitest";
import { notifyOrderCreated } from "@/lib/telegram/events";

const { lookup, enqueue } = vi.hoisted(() => ({ lookup: vi.fn(), enqueue: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ single: lookup }) }),
    }),
  }),
}));
vi.mock("@/lib/telegram/outbox", () => ({ enqueueTelegramNotification: enqueue }));

it("queues the seller reject action and assigns stable keys for retries", async () => {
  lookup.mockResolvedValue({
    data: {
      id: "test-order",
      order_number: "NOM-TEST",
      store: { name: "Test store", seller: { telegram_chat_id: "701" } },
      customer: { telegram_chat_id: "901" },
      items: [],
    },
  });
  await notifyOrderCreated("test-order");
  expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
    botType: "seller",
    dedupeKey: "seller:order_created:test-order",
    payload: expect.objectContaining({
      reply_markup: { inline_keyboard: [[
        expect.objectContaining({ callback_data: "order_status:test-order:accepted" }),
        expect.objectContaining({ callback_data: "order_status:test-order:rejected" }),
      ]] },
    }),
  }));
  expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
    botType: "customer", dedupeKey: "customer:order_created:test-order",
  }));
});

it("links an accepted card order to the buyer's payment instructions", async () => {
  const { notifyOrderStatusChanged } = await import("@/lib/telegram/events");
  enqueue.mockClear();
  lookup.mockResolvedValue({ data: {
    id: "test-order", order_number: "NOM-TEST", total_amount: 50000, payment_method: "card_on_delivery",
    store: { name: "Test store" }, customer: { id: "buyer", telegram_chat_id: "901" },
  } });
  await notifyOrderStatusChanged("test-order", "accepted");
  expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
    botType: "customer", payload: expect.objectContaining({ reply_markup: { inline_keyboard: [[
      expect.objectContaining({ web_app: { url: expect.stringMatching(/\/xaridor\/tg\?open=orders$/) } }),
    ]] } }),
  }));
});

it("escapes the seller's name and buyer notes in Telegram order messages", async () => {
  enqueue.mockClear();
  lookup.mockResolvedValue({data: {
    id: "test", store: {name: "A & B", seller: {telegram_chat_id: "701"}},
    delivery_notes: "<b>test</b>", items: [],
  }});
  await notifyOrderCreated("test");
  expect(enqueue.mock.calls[0][0].payload.text).toContain("A &amp; B");
  expect(enqueue.mock.calls[0][0].payload.text).toContain("&lt;b&gt;test&lt;/b&gt;");
});
