import { describe, expect, it } from "vitest";
import { buyerCheckoutPath, isBuyerCheckoutPath } from "@/lib/commerce/buyer-access";
import { getAiOffer, aiPlanAllowsPhotos, getFreeLookBalance } from "@/lib/ai/offers";

describe("buyer access", () => {
  it("requires a session for checkout without matching order history", () => {
    expect(isBuyerCheckoutPath(buyerCheckoutPath)).toBe(true);
    for (const path of ["/xaridor/savat", "/xaridor/buyurtmalar", "/xaridor/sevimlilar", "/xaridor/profil", "/xaridor/ai-stilist"]) {
      expect(isBuyerCheckoutPath(path)).toBe(false);
    }
  });
});

describe("AI Stylist offers", () => {
  it("uses the same three lifetime free looks across the profile and generator", () => {
    expect(getFreeLookBalance(0)).toBe(3);
    expect(getFreeLookBalance(2)).toBe(1);
    expect(getFreeLookBalance(5)).toBe(0);
  });

  it("uses server catalog prices and distinguishes monthly plans from add-ons", () => {
    expect(getAiOffer("standard")).toMatchObject({ kind: "ai_plan", priceUzs: 29000, looks: 60 });
    expect(getAiOffer("pro")).toMatchObject({ kind: "ai_plan", priceUzs: 79000, looks: 200 });
    expect(getAiOffer("specialist")).toMatchObject({ kind: "ai_plan", priceUzs: 160000, looks: 300 });
    expect(getAiOffer("pack_20")).toMatchObject({ kind: "look_pack", priceUzs: 15000, looks: 20 });
    expect(getAiOffer("__proto__")).toBeNull();
    expect(getAiOffer("free")).toBeNull();
  });

  it("permits uploaded photos only with Pro or Specialist", () => {
    expect(aiPlanAllowsPhotos("free")).toBe(false);
    expect(aiPlanAllowsPhotos("standard")).toBe(false);
    expect(aiPlanAllowsPhotos("pro")).toBe(true);
    expect(aiPlanAllowsPhotos("specialist")).toBe(true);
  });
});
