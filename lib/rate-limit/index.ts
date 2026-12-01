export {
  checkAndIncrementRateLimit,
  resetRateLimit,
  type RateLimitResult,
} from "@/lib/security/rate-limit";

import type { SupabaseClient } from "@supabase/supabase-js";
import { checkAndIncrementRateLimit, type RateLimitResult } from "@/lib/security/rate-limit";

export const RATE_LIMIT_PRESETS = {
  general: { maxAttempts: 30, windowMinutes: 1, lockoutMinutes: 1 },
  aiLook: { maxAttempts: 5, windowMinutes: 1, lockoutMinutes: 2 },
  receiptSubmit: { maxAttempts: 5, windowMinutes: 60, lockoutMinutes: 30 },
  totpVerify: { maxAttempts: 5, windowMinutes: 15, lockoutMinutes: 15 },
} as const;

export async function checkActionRateLimit(
  adminClient: SupabaseClient,
  actorKey: string,
  preset: keyof typeof RATE_LIMIT_PRESETS
): Promise<RateLimitResult> {
  const cfg = RATE_LIMIT_PRESETS[preset];
  return checkAndIncrementRateLimit(adminClient, `rl:${preset}:${actorKey}`, cfg);
}
