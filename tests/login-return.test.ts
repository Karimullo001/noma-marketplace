import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { from, exchange } = vi.hoisted(() => ({ from: vi.fn(), exchange: vi.fn() }));
vi.mock("@supabase/ssr", () => ({
  parseCookieHeader: () => [],
  createServerClient: () => ({ from, auth: { exchangeCodeForSession: exchange } }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabaseClient: () => ({ from }) }));
vi.mock("@/lib/telegram/config", () => ({ isAdminChatId: () => false }));
vi.mock("@/lib/config", () => ({
  isSupabaseConfigured: () => false, isAdminEmail: () => false,
  getSellerCodeExpiryHours: () => 24,
}));
vi.mock("@/lib/telegram/bot", () => ({ sendSellerCodeToAdminTelegram: vi.fn().mockResolvedValue({ sent: false }) }));

import { updateSessionAndGuardRoutes } from "@/lib/supabase/middleware";
import { GET as callback } from "@/app/auth/callback/route";

const site = "https://staging.example.invalid";

afterEach(() => vi.unstubAllEnvs());

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", site);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://local.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic");
});

it("keeps a buyer's destination and query when checkout needs sign-in", async () => {
  const result = await updateSessionAndGuardRoutes(new NextRequest(site + "/xaridor/buyurtma?source=menu"));
  const url = new URL(result.headers.get("location")!);
  expect(url.pathname).toBe("/xaridor/kirish");
  expect(url.searchParams.get("next")).toBe("/xaridor/buyurtma?source=menu");
});

it("takes a denied seller sign-in back to the seller login and keeps the target", async () => {
  const result = await callback(new NextRequest(site + "/auth/callback?error=access_denied&next=%2Fsotuvchi%2Fombor"));
  const url = new URL(result.headers.get("location")!);
  expect(url.pathname).toBe("/sotuvchi/kirish");
  expect(url.searchParams.get("next")).toBe("/sotuvchi/ombor");
  expect(url.searchParams.get("error")).toBe("oauth_denied");
});

it("sends an unapproved seller to the application page without generating an invitation just for logging in", async () => {
  exchange.mockResolvedValue({ data: { user: { id: "new-seller", email: "seller@example.invalid" } } });
  from.mockImplementation(() => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: "customer" } }) }) }),
    update: () => ({ eq: () => ({ eq: async () => ({}) }) }),
    insert: () => ({ select: () => ({ single: async () => ({ data: null }) }) }),
  }));
  const result = await callback(new NextRequest(site + "/auth/callback?code=synthetic&next=%2Fsotuvchi"));
  const url = new URL(result.headers.get("location")!);
  expect(url.pathname).toBe("/sotuvchi/ariza");
  expect(from).not.toHaveBeenCalledWith("seller_invitation_codes");
});

it("preserves the warehouse after an existing seller signs in", async () => {
  exchange.mockResolvedValue({ data: { user: { id: "existing-seller", email: "seller@example.invalid" } } });
  from.mockImplementation(() => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: "seller" } }) }) }),
  }));
  const result = await callback(new NextRequest(site + "/auth/callback?code=synthetic&next=%2Fsotuvchi%2Fombor"));
  expect(result.headers.get("location")).toBe(site + "/sotuvchi/ombor");
});
