import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { rpc, query } = vi.hoisted(() => ({ rpc: vi.fn(), query: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({ requireUser: async () => ({ ok: true, ctx: { userId: "fixture" } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabaseClient: () => ({ rpc, from: query }) }));

import { POST } from "@/app/api/xaridor/ai-look/route";

const submit = (body: Record<string, string>) => POST(new NextRequest("https://preview.example.invalid/api/xaridor/ai-look", {
  method: "POST", body: JSON.stringify(body),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("OPENAI_API_KEY", "sk-stylist-test-fixture");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("returns the approved product's public slug alongside the model's selected id", async () => {
  rpc.mockResolvedValueOnce({ data: { success: true, plan: "free", model: "fixture", usage_id: "look" } })
    .mockResolvedValueOnce({ data: { remainingTrials: 2 } });
  const catalog = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), gt: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({
    data: [{ id: "catalog-id", slug: "oq-koylak", name: "Ko‘ylak", base_price: 100000, images: [] }],
  }) };
  query.mockReturnValue(catalog);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify({
    look_title: "Obraz", selected_product_ids: ["catalog-id"],
  }) } }] })));
  const response = await submit({ prompt: "Yengil va qulay" });
  expect(response.status).toBe(200);
  expect((await response.json()).look.products).toEqual([expect.objectContaining({ slug: "oq-koylak", id: "catalog-id" })]);
  expect(catalog.select.mock.calls[0][0]).toContain("id, slug, name");
});

it("does not call the model when the server denies paid image access", async () => {
  rpc.mockResolvedValueOnce({ data: { success: false, reason: "image_requires_pro" } });
  const fetchModel = vi.fn();
  vi.stubGlobal("fetch", fetchModel);
  const response = await submit({ image: "data:image/jpeg;base64,/9j/2Q==" });
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ requiresPayment: true });
  expect(fetchModel).not.toHaveBeenCalled();
});
