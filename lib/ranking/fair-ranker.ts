import { V2_CONFIG } from "@/lib/config";

export type SellerPlanTier = "start" | "korinish" | "top";

export interface RankableItem {
  id: string;
  storeId: string;
  relevance: number; // 0..1
  distanceScore: number; // 0..1
  qualityScore: number; // 0..1
  storeRating: number;
  fulfillmentRate: number; // 0..100
  completedOrders: number;
  sellerPlan: SellerPlanTier;
  hasProductBoost: boolean;
  isNewSmallStore?: boolean;
}

export interface RankedItem extends RankableItem {
  finalScore: number;
  isPaidPlacement: boolean;
  badge: "Tavsiya" | "Reklama" | null;
}

export function passesQualityGate(item: Pick<RankableItem, "storeRating" | "fulfillmentRate" | "completedOrders">): boolean {
  if (item.completedOrders < 20) return true; // New stores exempt up to 20 orders
  return item.storeRating >= 3.8 && item.fulfillmentRate >= 85;
}

export function computeFairRankedList(items: RankableItem[], rotationOffset = 0): RankedItem[] {
  const scored: RankedItem[] = items.map((item) => {
    const base = item.relevance * 0.5 + item.distanceScore * 0.3 + item.qualityScore * 0.2;
    const eligibleForBoost = passesQualityGate(item);

    let boostMultiplier = 0;
    let badge: "Tavsiya" | "Reklama" | null = null;
    if (eligibleForBoost) {
      if (item.hasProductBoost) {
        boostMultiplier = V2_CONFIG.maxBoostPct / 100; // 0.40
        badge = "Reklama";
      } else if (item.sellerPlan === "top") {
        boostMultiplier = 0.35;
        badge = "Tavsiya";
      } else if (item.sellerPlan === "korinish") {
        boostMultiplier = 0.20;
        badge = "Tavsiya";
      }
    }

    const cappedMultiplier = Math.min(V2_CONFIG.maxBoostPct / 100, boostMultiplier);
    const finalScore = base * (1 + cappedMultiplier);

    return {
      ...item,
      finalScore,
      isPaidPlacement: badge !== null,
      badge,
    };
  });

  // Sort by score descending, breaking ties fairly using rotationOffset
  scored.sort((a, b) => {
    const diff = b.finalScore - a.finalScore;
    if (Math.abs(diff) > 0.001) return diff;
    const hashA = (a.storeId.charCodeAt(0) + rotationOffset) % 97;
    const hashB = (b.storeId.charCodeAt(0) + rotationOffset) % 97;
    return hashB - hashA;
  });

  // Enforce MAX_PAID_IN_TOP10 (3) and at least 1 organic new/small store in top 10
  const result: RankedItem[] = [];
  const deferredPaid: RankedItem[] = [];
  let paidInTop10 = 0;

  for (const item of scored) {
    if (result.length < 10 && item.isPaidPlacement) {
      if (paidInTop10 >= V2_CONFIG.maxPaidInTop10) {
        deferredPaid.push(item);
        continue;
      }
      paidInTop10++;
    }
    result.push(item);
  }

  // Ensure at least 1 organic item in top 10 if available
  if (result.length >= 10) {
    const top10HasOrganic = result.slice(0, 10).some((x) => !x.isPaidPlacement);
    if (!top10HasOrganic) {
      const organicIdx = result.findIndex((x, idx) => idx >= 10 && !x.isPaidPlacement);
      if (organicIdx !== -1) {
        const [organic] = result.splice(organicIdx, 1);
        result.splice(9, 0, organic);
      }
    }
  }

  // Append deferred paid items after top 10
  result.splice(10, 0, ...deferredPaid);
  return result;
}
