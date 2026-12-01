import { z } from "zod";
import { V2_CONFIG } from "@/lib/config";

export const aiLookResponseSchema = z.object({
  title: z.string().min(2).max(120),
  description: z.string().min(5).max(500),
  items: z
    .array(
      z.object({
        product_id: z.string().min(1),
        reason: z.string().max(200).optional(),
      })
    )
    .min(1)
    .max(6),
});

export interface CandidateProduct {
  id: string;
  name: string;
  category: string;
  color?: string;
  price_uzs: number;
  relevanceScore: number; // 0..100
  boostFactor?: number; // 1.0..2.5
}

/**
 * Ranks candidates ensuring paid boost NEVER overrides poor organic relevance.
 * Boost is capped at MAX_BOOST_PCT (40%) of the organic relevance score.
 */
export function rankLookCandidates(candidates: CandidateProduct[]): CandidateProduct[] {
  return [...candidates].sort((a, b) => {
    const scoreA = a.relevanceScore * (1 + Math.min(V2_CONFIG.maxBoostPct / 100, ((a.boostFactor || 1) - 1) * 0.2));
    const scoreB = b.relevanceScore * (1 + Math.min(V2_CONFIG.maxBoostPct / 100, ((b.boostFactor || 1) - 1) * 0.2));
    return scoreB - scoreA;
  });
}

/**
 * Validates AI JSON output against real in-stock candidates and fills gaps with deterministic fallback.
 */
export function validateAndBuildLook(
  rawJson: unknown,
  inStockCandidates: CandidateProduct[],
  desiredCount = 3
): { valid: boolean; usedFallback: boolean; title: string; description: string; productIds: string[] } {
  const inStockMap = new Map(inStockCandidates.map((c) => [c.id, c]));
  const parsed = aiLookResponseSchema.safeParse(rawJson);

  if (parsed.success) {
    const verifiedIds: string[] = [];
    for (const item of parsed.data.items) {
      if (inStockMap.has(item.product_id) && !verifiedIds.includes(item.product_id)) {
        verifiedIds.push(item.product_id);
      }
    }

    if (verifiedIds.length > 0) {
      // Fill remaining slots from ranked in-stock candidates if needed
      const ranked = rankLookCandidates(inStockCandidates);
      for (const cand of ranked) {
        if (verifiedIds.length >= desiredCount) break;
        if (!verifiedIds.includes(cand.id)) {
          verifiedIds.push(cand.id);
        }
      }
      return {
        valid: true,
        usedFallback: false,
        title: parsed.data.title,
        description: parsed.data.description,
        productIds: verifiedIds,
      };
    }
  }

  // Deterministic rule-based fallback
  const fallbackIds = rankLookCandidates(inStockCandidates)
    .slice(0, desiredCount)
    .map((c) => c.id);

  return {
    valid: false,
    usedFallback: true,
    title: "Katalogdan mos to'plam",
    description: "Mavjud ombordagi kiyimlardan rang va uslub bo'yicha tanlangan to'plam.",
    productIds: fallbackIds,
  };
}

/**
 * Specialist 15% coupon discount:
 * - Only when subtotal >= DISCOUNT_MIN_ORDER_UZS (150,000)
 * - Capped at DISCOUNT_MAX_UZS (40,000)
 * - Rounded DOWN to nearest 100 UZS
 */
export function calculateSpecialistCouponDiscount(
  subtotalUzs: number,
  subsidyEnabled = V2_CONFIG.subsidyEnabled
): number {
  if (!subsidyEnabled) return 0;
  if (subtotalUzs < V2_CONFIG.discountMinOrderUzs) return 0;

  const rawDiscount = Math.floor((subtotalUzs * V2_CONFIG.specialistDiscountPct) / 100);
  const capped = Math.min(V2_CONFIG.discountMaxUzs, rawDiscount);
  return Math.floor(capped / 100) * 100;
}
