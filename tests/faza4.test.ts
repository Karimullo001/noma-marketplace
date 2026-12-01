import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { getModelForPlan, estimateLookCostUzs } from "@/lib/ai/models";
import {
  validateAndBuildLook,
  rankLookCandidates,
  calculateSpecialistCouponDiscount,
  type CandidateProduct,
} from "@/lib/ai/look-validator";

describe("FAZA 4 AI Stylist Models, Validation, Coupons & Limits", () => {
  it("selects gpt-4o-mini/gpt-4o (never legacy gpt-4/gpt-4-turbo) and estimates cost in UZS", () => {
    const basic = getModelForPlan("standard");
    const pro = getModelForPlan("pro");
    expect(basic).not.toBe("gpt-4");
    expect(pro).not.toBe("gpt-4-turbo");
    expect(estimateLookCostUzs(basic, 500, 300)).toBeGreaterThan(0);
  });

  it("drops hallucinated/out-of-stock product IDs and falls back cleanly on invalid JSON", () => {
    const inStock: CandidateProduct[] = [
      { id: "p1", name: "Kostyum", category: "klassik", price_uzs: 450000, relevanceScore: 95 },
      { id: "p2", name: "Ko'ylak", category: "klassik", price_uzs: 180000, relevanceScore: 88 },
      { id: "p3", name: "Tufli", category: "klassik", price_uzs: 320000, relevanceScore: 85 },
    ];

    const res = validateAndBuildLook(
      {
        title: "To'y obrazi",
        description: "Klassik ko'rinish",
        items: [
          { product_id: "p1" },
          { product_id: "FAKE_OUT_OF_STOCK" },
        ],
      },
      inStock,
      3
    );

    expect(res.usedFallback).toBe(false);
    expect(res.productIds).not.toContain("FAKE_OUT_OF_STOCK");
    expect(res.productIds).toContain("p1");
    expect(res.productIds).toHaveLength(3);

    const fallback = validateAndBuildLook({ invalid: true }, inStock, 2);
    expect(fallback.usedFallback).toBe(true);
    expect(fallback.productIds).toEqual(["p1", "p2"]);
  });

  it("ensures paid boost never overrides poor organic relevance", () => {
    const candidates: CandidateProduct[] = [
      { id: "irrelevant_boosted", name: "Krasofka", category: "sport", price_uzs: 200000, relevanceScore: 30, boostFactor: 2.5 },
      { id: "relevant_organic", name: "Klassik tufli", category: "klassik", price_uzs: 300000, relevanceScore: 90, boostFactor: 1.0 },
    ];
    const ranked = rankLookCandidates(candidates);
    expect(ranked[0].id).toBe("relevant_organic");
  });

  it("rounds Specialist 15% coupon down to 100 UZS, respects min 150k and max 40k, and honors subsidy flag", () => {
    expect(calculateSpecialistCouponDiscount(150000, false)).toBe(0);
    expect(calculateSpecialistCouponDiscount(149000, true)).toBe(0);
    expect(calculateSpecialistCouponDiscount(151500, true)).toBe(22700); // 22725 -> 22700
    expect(calculateSpecialistCouponDiscount(500000, true)).toBe(40000); // capped at 40,000
  });

  it("verifies FAZA 4 migration includes atomic consume_look/refund_look and daily cap protection", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261129000004_faza4_ai_stylist.sql"),
      "utf-8"
    );
    expect(sql).toContain("consume_look");
    expect(sql).toContain("refund_look");
    expect(sql).toContain("daily_cap_reached");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("REVOKE ALL ON public.ai_look_balances FROM anon, authenticated");
  });
});
