import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { OAuthButtons } from "@/components/shared/auth-oauth-buttons";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("does not show a clickable provider when Web sign-in is unavailable", () => {
  const html = renderToStaticMarkup(createElement(OAuthButtons, {
    nextPath: "/xaridor/savat", googleEnabled: false, appleEnabled: false,
    supabaseReady: true, allowApple: false,
  }));
  expect(html).not.toContain("<button");
  expect(html).toContain("Veb orqali kirish hozircha mavjud emas");
});

it("never falls back to production bot usernames in a Vercel preview", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("TELEGRAM_ADMIN_BOT_USERNAME", "");
  vi.stubEnv("TELEGRAM_SELLER_BOT_USERNAME", "isolated_seller_bot");
  const { TELEGRAM_CONFIG } = await import("@/lib/telegram/config");
  expect(TELEGRAM_CONFIG.adminBotUsername).toBe("");
  expect(TELEGRAM_CONFIG.sellerBotUsername).toBe("isolated_seller_bot");
});
