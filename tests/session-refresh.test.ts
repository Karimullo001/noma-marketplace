import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { updateSessionAndGuardRoutes } from "@/lib/supabase/middleware";

vi.mock("@/lib/config", () => ({ isSupabaseConfigured: () => true }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, { cookies }: { cookies: { setAll: (items: { name: string; value: string; options: { path: string } }[]) => void } }) => ({
    auth: { getUser: async () => {
      cookies.setAll([{ name: "session", value: "refreshed", options: { path: "/" } }]);
      return { data: { user: { id: "seller" } } };
    } },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: "seller" } }) }) }) }),
  }),
}));

it.each(["ombor", "buyurtmalar"])("forwards refreshed cookies to the seller %s page in the same request", async (path) => {
  const res = await updateSessionAndGuardRoutes(new NextRequest("https://example.invalid/sotuvchi/" + path, { headers: { cookie: "session=expired" } }));
  expect(res.headers.get("x-middleware-request-cookie")).toContain("session=refreshed");
  expect(res.cookies.get("session")?.value).toBe("refreshed");
});
