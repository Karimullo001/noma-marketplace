import { V2_CONFIG } from "@/lib/config";
import type { AiPlanTier } from "@/lib/ai/models";

export const AI_OFFERS = [
  ...Object.entries(V2_CONFIG.aiPlans).map(([code, plan]) => ({
    code, kind: "ai_plan" as const, looks: plan.monthlyLimit, priceUzs: plan.priceUzs,
  })),
  ...Object.entries(V2_CONFIG.aiPacks).map(([code, pack]) => ({ code, kind: "look_pack" as const, ...pack })),
];

export function getAiOffer(code: unknown) {
  return AI_OFFERS.find((offer) => offer.code === code) ?? null;
}

export function aiPlanAllowsPhotos(plan: AiPlanTier) {
  return plan === "pro" || plan === "specialist";
}

export function getFreeLookBalance(previousLooks: number) {
  return Math.max(0, V2_CONFIG.aiFreeTrialLooks - previousLooks);
}
