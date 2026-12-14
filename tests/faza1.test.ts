
vi.mock("@/lib/idempotency", () => ({
  claimProcessedUpdate: vi.fn(async () => true),
  completeProcessedResponse: vi.fn(async (_bot: string, _updateId: number | undefined, response: Response) => response),
  failProcessedUpdate: vi.fn(async () => undefined),
}));

const { claimTap } = vi.hoisted(() => ({ claimTap: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({ rpc: claimTap }),
}));

import { describe, expect, it, vi, beforeEach } from "vitest";
import { claimCallbackTap } from "@/lib/telegram/callback-guard";
import { UZ_MESSAGES } from "@/lib/messages/uz";
import { NextRequest } from "next/server";

describe("FAZA 1 Bot Speed, Auth, Checkout Idempotency & UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("uses a durable claim for each bot, message and action", async () => {
    claimTap.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: false });
    await expect(claimCallbackTap("seller", 88, 12345, 99, "order_status:1:accepted")).resolves.toBe(true);
    await expect(claimCallbackTap("seller", 89, 12345, 99, "order_status:1:accepted")).resolves.toBe(false);
    expect(claimTap).toHaveBeenLastCalledWith("claim_telegram_callback", {
      p_bot_type: "seller", p_chat_id: "12345", p_message_id: 99,
      p_callback_data: "order_status:1:accepted", p_update_id: 89,
    });
  });

  it("handles customer bot callback_query quickly (< 800ms) with mocked fetch", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { message_id: 1 } }),
      }))
    );

    claimTap.mockResolvedValue({ data: true });
    const { POST } = await import("@/app/api/telegram/customer/webhook/route");
    const req = new NextRequest("http://localhost:3000/api/telegram/customer/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        update_id: 990001,
        callback_query: {
          id: "cb_1",
          from: { id: 777111, first_name: "Ali" },
          message: { message_id: 10, chat: { id: 777111, type: "private" } },
          data: "help",
        },
      }),
    });

    const t0 = Date.now();
    const res = await POST(req);
    const latency = Date.now() - t0;

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(latency).toBeLessThan(800);
  });

  it("contains centralized Uzbek messages for auth, orders, and admin", () => {
    expect(UZ_MESSAGES.auth.openCustomerMiniApp).toContain("NOMA Marketni ochish");
    expect(UZ_MESSAGES.orders.duplicateCheckout).toBeTruthy();
    expect(UZ_MESSAGES.admin.totpRequired).toContain("2FA");
  });
});
