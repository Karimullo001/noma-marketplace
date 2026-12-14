import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/xaridor/favorites/route";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({ requireRole: async () => ({ ok: true, ctx: { userId: "buyer" } }) }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from }) }));
const product_id = "730e80e1-395e-4253-84ed-42645508adab";
const send = (favorited: boolean) => POST(new Request("http://localhost/api/xaridor/favorites", {
  method: "POST", body: JSON.stringify({ product_id, favorited }),
}));
const query = {
  upsert: vi.fn(), delete: vi.fn(), eq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn(), insert: vi.fn(),
};
beforeEach(() => {
  vi.resetAllMocks();
  from.mockReturnValue(query);
  query.select.mockReturnThis();
  query.eq.mockReturnThis();
  query.maybeSingle.mockResolvedValue({ data: { id: "saved" } });
  query.delete.mockReturnThis();
  query.upsert.mockResolvedValue({ error: null });
});
it("repeated saves retain the favorite even when it already exists", async () => {
  for (const res of await Promise.all([send(true), send(true)])) {
    expect(await res.json()).toEqual({ favorited: true });
  }
  expect(query.delete).not.toHaveBeenCalled();
  expect(query.upsert).toHaveBeenCalledWith({ user_id: "buyer", product_id }, { onConflict: "user_id,product_id", ignoreDuplicates: true });
});
it("scopes removals to the user's product even when the favorite is already gone", async () => {
  query.maybeSingle.mockResolvedValue({ data: null });
  expect(await (await send(false)).json()).toEqual({ favorited: false });
  expect(query.eq).toHaveBeenCalledWith("user_id", "buyer");
  expect(query.eq).toHaveBeenCalledWith("product_id", product_id);
});
it("reports a failed write to the client", async () => {
  query.upsert.mockResolvedValue({ error: { message: "write failed" } });
  expect((await send(true)).ok).toBe(false);
});
