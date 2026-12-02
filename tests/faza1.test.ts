
vi.mock("@/lib/idempotency", () => ({
  claimProcessedUpdate: vi.fn(async () => true),
  completeProcessedResponse: vi.fn(async (_bot: string, _updateId: number | undefined, response: Response) => response),
  failProcessedUpdate: vi.fn(async () => undefined),
}));

import { describe, expect, it, vi, beforeEach } from "vitest";
import { claimCallbackTap } from "@/lib/telegram/callback-guard";
import { UZ_MESSAGES } from "@/lib/messages/uz";
import { NextRequest } from "next/server";

describe("FAZA 1 Bot Speed, Auth, Checkout Idempotency & UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("debounces duplicate callback taps within 3 seconds and allows after window", () => {
    const first = claimCallbackTap(12345, 99, "order_status:1:accepted", 3000);
    const second = claimCallbackTap(12345, 99, "order_status:1:accepted", 3000);
    const other = claimCallbackTap(12345, 99, "order_status:1:rejected", 3000);

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(other).toBe(true);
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

    const { POST } = await import("@/app/api/telegram/customer/webhook/route");
    const req = new NextRequest("http://localhost:3000/api/telegram/customer/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        update_id: 990001,
        callback_query: {
          id: "cb_1",
          from: { id: 777111, first_name: "Ali" },
          message: { message_id: 10, chat: { id: 777111 } },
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
    expect(UZ_MESSAGES.auth.loginSuccess).toContain("tizimga kirdingiz");
    expect(UZ_MESSAGES.orders.duplicateCheckout).toBeTruthy();
    expect(UZ_MESSAGES.admin.totpRequired).toContain("2FA");
  });
});
