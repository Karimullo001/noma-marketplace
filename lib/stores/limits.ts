import { V2_CONFIG } from "@/lib/config";
import type { SellerPlanTier } from "@/lib/ranking/fair-ranker";

export function getSellerProductLimit(plan: SellerPlanTier): number {
  return V2_CONFIG.sellerPlans[plan].productLimit;
}

export function requiresPreModeration(existingProductCount: number): boolean {
  return existingProductCount < 5;
}

export function canPurchaseSellerSubscription(params: {
  verificationStatus: string;
  locationVerified: boolean;
  approvedProductsCount: number;
  hasWorkingHours: boolean;
}): { eligible: boolean; reason?: string } {
  if (params.verificationStatus !== "approved") {
    return { eligible: false, reason: "Do'kon admin tomonidan tasdiqlangan bo'lishi kerak." };
  }
  if (!params.locationVerified) {
    return { eligible: false, reason: "Do'kon joylashuvi tasdiqlangan bo'lishi kerak." };
  }
  if (params.approvedProductsCount < 5) {
    return { eligible: false, reason: "Kamida 5 ta tasdiqlangan mahsulot bo'lishi kerak." };
  }
  if (!params.hasWorkingHours) {
    return { eligible: false, reason: "Do'kon ish vaqti kiritilgan bo'lishi kerak." };
  }
  return { eligible: true };
}

export function shouldExtendGuarantee(params: {
  impressionsCount: number;
  extendedOnce: boolean;
  passesQuality: boolean;
}): boolean {
  if (params.extendedOnce || !params.passesQuality) return false;
  return params.impressionsCount < V2_CONFIG.minGuaranteedImpressions;
}
