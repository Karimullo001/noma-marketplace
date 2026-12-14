import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PATCH, POST } from "@/app/api/complaints/route";

const { send, from } = vi.hoisted(() => ({ send: vi.fn().mockResolvedValue(undefined), from: vi.fn() }));
vi.mock("@/lib/telegram/client", async (original) => ({
  ...await original<typeof import("@/lib/telegram/client")>(), sendTelegramMessage: send,
}));
vi.mock("@/lib/telegram/config", () => ({ getAdminChatIds: () => ["fixture"] }));
vi.mock("@/lib/auth/guards", () => ({
  getAuthenticatedContext: async () => ({ userId: "seller", profile: { full_name: "A & B", role: "seller" } }),
  requireRole: async () => ({ ok: true }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabaseClient: () => ({ from }) }));
const request = (method: string, body: unknown) => new NextRequest("http://localhost/api/complaints", { method, body: JSON.stringify(body) });
it("sends the reporter and message as literal Telegram text", async () => {
  const query = { insert: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), single: async () => ({ data: { id: "ticket" } }) };
  from.mockReturnValue(query);
  const result = await POST(request("POST", { subject: "Savol & javob", description: "Narx < 100" }));
  expect(result.status).toBe(201);
  expect(send.mock.calls[0][2].text).toContain("A &amp; B");
  expect(send.mock.calls[0][2].text).toContain("Narx &lt; 100");
});
it("rejects a non-text subject and unsupported decisions before storage", async () => {
  expect((await POST(request("POST", { subject: 34, description: "Savol" }))).status).toBe(400);
  expect((await PATCH(request("PATCH", { id: "87127c12-b1a8-436a-81ac-b5e682eeb777", status: "other" }))).status).toBe(400);
});
