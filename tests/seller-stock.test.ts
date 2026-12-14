import { expect, it, vi } from "vitest";
import { PATCH } from "@/app/api/sotuvchi/stock/route";

const { from, notify } = vi.hoisted(() => ({ from: vi.fn(), notify: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({
  requireRole: async () => ({ ok: true, ctx: { store: { id: "store" } } }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ from }),
}));
vi.mock("@/lib/telegram/events", () => ({ notifySellerLowStock: notify }));

it("returns the existing stock without dispatching another alert when the quantity is already set", async () => {
  const variant = { id: "24d2ba32-5b94-4c4f-94ca-3ef8f01c97fb", stock_quantity: 2 };
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn()
      .mockResolvedValueOnce({ data: { id: variant.id } })
      .mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({ data: variant }),
    single: vi.fn().mockResolvedValue({ data: variant }),
  };
  from.mockReturnValue(query);
  notify.mockResolvedValue(undefined);

  const response = await PATCH(new Request("http://localhost/api/sotuvchi/stock", {
    method: "PATCH",
    body: JSON.stringify({ variant_id: variant.id, stock_quantity: 2 }),
  }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ variant });
  expect(query.neq).toHaveBeenCalledWith("stock_quantity", 2);
  expect(notify).not.toHaveBeenCalled();
});

it("rejects an outdated stock edit after the available quantity changed", async () => {
  const id = "24d2ba32-5b94-4c4f-94ca-3ef8f01c97fb";
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), neq: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(), maybeSingle: vi.fn()
      .mockResolvedValueOnce({ data: { id } })
      .mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({ data: { id, stock_quantity: 2 } }),
  };
  from.mockReturnValue(query);
  const response = await PATCH(new Request("http://localhost/api/sotuvchi/stock", {
    method: "PATCH", body: JSON.stringify({ variant_id: id, stock_quantity: 6, expected_quantity: 5 }),
  }));
  expect(response.status).toBe(409);
  expect((await response.json()).variant.stock_quantity).toBe(2);
  expect(query.eq).toHaveBeenCalledWith("stock_quantity", 5);
});
