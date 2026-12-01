import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { computeFairRankedList, passesQualityGate, type RankableItem } from "@/lib/ranking/fair-ranker";
import { getSellerProductLimit, requiresPreModeration, canPurchaseSellerSubscription, shouldExtendGuarantee } from "@/lib/stores/limits";

describe("FAZA 5 Store Verification, Moderation, Seller Plans & Fair Ranking", () => {
  it("enforces quality gate on boost eligibility after 20 orders", () => {
    expect(passesQualityGate({ storeRating: 3.5, fulfillmentRate: 70, completedOrders: 10 })).toBe(true);
    expect(passesQualityGate({ storeRating: 3.5, fulfillmentRate: 90, completedOrders: 25 })).toBe(false);
    expect(passesQualityGate({ storeRating: 4.5, fulfillmentRate: 80, completedOrders: 25 })).toBe(false);
    expect(passesQualityGate({ storeRating: 4.5, fulfillmentRate: 92, completedOrders: 25 })).toBe(true);
  });

  it("caps paid placements in top 10 to MAX_PAID_IN_TOP10=3 and attaches mandatory badge", () => {
    const items: RankableItem[] = Array.from({ length: 15 }, (_, i) => ({
      id: `item-${i}`,
      storeId: `store-${i}`,
      relevance: 0.8 - i * 0.01,
      distanceScore: 0.8,
      qualityScore: 0.8,
      storeRating: 4.8,
      fulfillmentRate: 96,
      completedOrders: 50,
      sellerPlan: i < 6 ? "top" : "start",
      hasProductBoost: false,
    }));

    const ranked = computeFairRankedList(items);
    const top10 = ranked.slice(0, 10);
    const paidInTop10 = top10.filter((x) => x.isPaidPlacement);

    expect(paidInTop10.length).toBeLessThanOrEqual(3);
    expect(paidInTop10.every((x) => x.badge === "Tavsiya" || x.badge === "Reklama")).toBe(true);
    expect(top10.some((x) => !x.isPaidPlacement)).toBe(true);
  });

  it("enforces product limits, first-5 pre-moderation, subscription eligibility, and 1-time guarantee", () => {
    expect(getSellerProductLimit("start")).toBe(30);
    expect(getSellerProductLimit("korinish")).toBe(150);
    expect(getSellerProductLimit("top")).toBe(500);

    expect(requiresPreModeration(4)).toBe(true);
    expect(requiresPreModeration(5)).toBe(false);

    expect(
      canPurchaseSellerSubscription({
        verificationStatus: "approved",
        locationVerified: true,
        approvedProductsCount: 5,
        hasWorkingHours: true,
      }).eligible
    ).toBe(true);

    expect(shouldExtendGuarantee({ impressionsCount: 300, extendedOnce: false, passesQuality: true })).toBe(true);
    expect(shouldExtendGuarantee({ impressionsCount: 300, extendedOnce: true, passesQuality: true })).toBe(false);
  });

  it("verifies FAZA 5 migration includes product_reports, waitlist, funnel dedupe, and RLS", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261129000005_faza5_moderation_ranking.sql"),
      "utf-8"
    );
    expect(sql).toContain("product_reports");
    expect(sql).toContain("top_slot_waitlist");
    expect(sql).toContain("idx_funnel_dedupe");
    expect(sql).toContain("REVOKE ALL ON public.product_reports FROM anon, authenticated");
  });
});
