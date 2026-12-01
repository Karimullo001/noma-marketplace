export type AiPlanTier = "free" | "standard" | "pro" | "specialist";

export const AI_MODELS = {
  basic: process.env.AI_MODEL_BASIC || "gpt-4o-mini",
  pro: process.env.AI_MODEL_PRO || "gpt-4o",
} as const;

// Approximate UZS cost per 1M tokens (1 USD ≈ 12,800 UZS)
const MODEL_PRICING_UZS_PER_1M: Record<string, { input: number; output: number }> = {
  "gpt-4o-mini": { input: 1920, output: 7680 },
  "gpt-4.1-mini": { input: 5120, output: 20480 },
  "gpt-4o": { input: 32000, output: 128000 },
  "gpt-4.1": { input: 25600, output: 102400 },
};

export function getModelForPlan(plan: AiPlanTier): string {
  if (plan === "pro" || plan === "specialist") {
    return AI_MODELS.pro;
  }
  return AI_MODELS.basic;
}

export function getCandidateLimitForPlan(plan: AiPlanTier): number {
  return plan === "pro" || plan === "specialist" ? 15 : 8;
}

export function estimateLookCostUzs(model: string, inputTokens: number, outputTokens: number): number {
  const pricing = MODEL_PRICING_UZS_PER_1M[model] || MODEL_PRICING_UZS_PER_1M["gpt-4o-mini"];
  const cost = (inputTokens * pricing.input + outputTokens * pricing.output) / 1_000_000;
  return Math.max(1, Math.round(cost));
}
