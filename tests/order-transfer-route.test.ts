import { vi, it, expect, beforeEach } from "vitest";
import { POST } from "@/app/api/orders/[id]/transfer/route";
const { guard, rpc } = vi.hoisted(() => ({ guard: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({ requireUser: guard }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabaseClient: () => ({ rpc }) }));
const id = "11111111-1111-4111-8111-111111111111";
const claimId = "22222222-2222-4222-8222-222222222222";
function request(action: string) {
  return new Request("https://fixture.invalid", { method: "POST", body: JSON.stringify({ action, claimId, amount: 50000, reference: " ref-01234 ", actor: "someone-else" }) });
}
beforeEach(() => { vi.clearAllMocks(); guard.mockResolvedValue({ ok: true, ctx: { userId: "buyer", profile: { role: "customer" } } }); });

it("binds the bank reference to the session and preserves the claim on a retry", async () => {
  rpc.mockResolvedValue({ data: { ok: true } });
  const responses = await Promise.all([POST(request("submit"), { params: { id } }), POST(request("submit"), { params: { id } })]);
  expect(responses.map(x => x.status)).toEqual([200,200]);
  for (const args of rpc.mock.calls) expect(args).toEqual(["review_order_transfer", {
    p_order: id, p_actor: "buyer", p_action: "submit", p_reference: "REF-01234", p_claim: claimId, p_amount: 50000,
  }]);
});
it("requires a seller for decisions", async () => {
  expect((await POST(request("approve"), { params: { id } })).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
});
it("reports a reconciliation conflict without marking the order paid", async () => {
  guard.mockResolvedValue({ ok: true, ctx: { userId: "seller", profile: { role: "seller" } } });
  rpc.mockResolvedValue({ data: { ok: false } });
  expect((await POST(request("approve"), { params: { id } })).status).toBe(409);
});
