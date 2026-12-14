import { expect, it, vi, afterEach } from "vitest";
import { POST } from "@/app/api/xaridor/ai-subscriptions/route";
import { POST as decide } from "@/app/api/admin/ai-payments/route";
import { encryptStorePaymentCard } from "@/lib/payments/store-card";
const { rpc, from, telegram } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), telegram: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({
  requireUser: async () => ({ ok: true, ctx: { userId: "buyer" } }),
  requireAdmin: async () => ({ ok: true, ctx: { profile: { telegram_id: "admin" } } }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabaseClient: () => ({ rpc, from }) }));
vi.mock("@/lib/telegram/payment-context", () => ({ inTelegramApp: telegram, starsRequired: "Stars" }));
function request(body: object) {return new Request("https://fixture.invalid", { method: "POST", body: JSON.stringify(body) });}
afterEach(() => {vi.unstubAllEnvs();vi.resetAllMocks();});
it("does not create a card payment for digital services inside the Telegram mini app", async () => {
  telegram.mockReturnValue(true);
  expect((await POST(request({ offer: "standard" }))).status).toBe(409);
  expect(rpc).not.toHaveBeenCalled();
});
it("keeps the recipient of a previously issued web request when the platform changes its card", async () => {
  vi.stubEnv("PAYMENT_CARD_NUMBER", "4000000000000002"); vi.stubEnv("PAYMENT_CARD_HOLDER", "NEW HOLDER");
  vi.stubEnv("ENCRYPTION_KEYS",JSON.stringify({ v1: "ab".repeat(32) })); vi.stubEnv("BLIND_INDEX_KEY","synthetic-blind-index");
  const stored=encryptStorePaymentCard("4111111111111111","ORIGINAL HOLDER");
  rpc.mockResolvedValue({data:{id:"existing"}});
  from.mockReturnValue({select:()=>({eq:()=>({single:async()=>({data:stored})})})});
  const res=await POST(request({offer:"standard"}));
  expect(res.status).toBe(200);
  expect((await res.json()).paymentDetails).toMatchObject({cardNumber:"4111 1111 1111 1111", holder:"ORIGINAL HOLDER"});
});
it("requires a bank transaction reference before an admin can approve a web subscription", async () => {
  expect((await decide(request({ id: crypto.randomUUID(), action: "approve", received: 29000 }))).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
});
