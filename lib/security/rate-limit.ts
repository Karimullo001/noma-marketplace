import type { SupabaseClient } from "@supabase/supabase-js";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  lockedUntil?: string;
  message?: string;
}

/**
 * Database-backed atomic rate limiting.
 * Increment/lock decision is performed by a single SECURITY DEFINER RPC so
 * concurrent Vercel instances cannot race between SELECT and UPSERT.
 */
export async function checkAndIncrementRateLimit(
  adminClient: SupabaseClient,
  key: string,
  options: { maxAttempts: number; windowMinutes: number; lockoutMinutes: number }
): Promise<RateLimitResult> {
  const { data, error } = await adminClient.rpc("consume_rate_limit", {
    p_key: key,
    p_max_attempts: options.maxAttempts,
    p_window_seconds: options.windowMinutes * 60,
    p_lockout_seconds: options.lockoutMinutes * 60,
  });

  // Fail closed: a database outage must not disable brute-force protection.
  if (error || !data || typeof data.allowed !== "boolean") {
    console.error("[RateLimit] Atomic rate-limit RPC failed:", error?.message || "Invalid RPC response");
    return {
      allowed: false,
      remaining: 0,
      message: "Xavfsizlik tekshiruvi vaqtincha ishlamayapti. Birozdan keyin qayta urinib ko'ring.",
    };
  }

  return {
    allowed: data.allowed,
    remaining: Number.isFinite(data.remaining) ? Math.max(0, Number(data.remaining)) : 0,
    lockedUntil: typeof data.locked_until === "string" ? data.locked_until : undefined,
    message: data.allowed
      ? undefined
      : "Urinishlar limiti tugadi. Hisob " + options.lockoutMinutes + " daqiqaga vaqtincha bloklandi.",
  };
}

export async function resetRateLimit(adminClient: SupabaseClient, key: string): Promise<void> {
  const { error } = await adminClient.from("auth_rate_limits").delete().eq("key", key);
  if (error) {
    console.error("[RateLimit] Failed to reset rate limit:", error.message);
  }
}
