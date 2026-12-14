import { describe, expect, it } from "vitest";
import { getTelegramMiniAppUrl, getTelegramMiniAppDestination } from "@/lib/telegram/mini-app-links";

const siteUrl = "https://preview.example.invalid/";

describe("Telegram Mini App deep links", () => {
  it.each([
    ["customer", getTelegramMiniAppUrl(siteUrl, "customer", "orders"), "/xaridor/tg?open=orders", "/xaridor/buyurtmalar"],
    ["customer", getTelegramMiniAppUrl(siteUrl, "customer", "profile"), "/xaridor/tg?open=profile", "/xaridor/profil"],
    ["seller", getTelegramMiniAppUrl(siteUrl, "seller", "stock"), "/sotuvchi/tg?open=stock", "/sotuvchi/ombor"],
    ["seller", getTelegramMiniAppUrl(siteUrl, "seller", "orders"), "/sotuvchi/tg?open=orders", "/sotuvchi/buyurtmalar"],
    ["seller", getTelegramMiniAppUrl(siteUrl, "seller", "analytics"), "/sotuvchi/tg?open=analytics", "/sotuvchi/tahlil"],
    ["admin", getTelegramMiniAppUrl(siteUrl, "admin", "subscriptions"), "/admin/tg?open=subscriptions", "/admin/ai-tolovlar"],
  ] as const)("opens %s links through the matching authentication bridge", (bot, href, bridge, destination) => {
    const url = new URL(href);
    expect(url.pathname + url.search).toBe(bridge);
    expect(getTelegramMiniAppDestination(bot, url.search)).toBe(destination);
  });

  it("keeps payment review out of seller and buyer deep links", () => {
    expect(getTelegramMiniAppDestination("seller", "?open=subscriptions")).toBeNull();
    expect(getTelegramMiniAppDestination("customer", "?open=subscriptions")).toBeNull();
  });

  it.each(["?open=https://example.invalid", "?open=//example.invalid", "?open=stock", "?open=orders&open=stock"])(
    "ignores unrecognized or ambiguous buyer destinations %s",
    (search) => expect(getTelegramMiniAppDestination("customer", search)).toBeNull()
  );
});
