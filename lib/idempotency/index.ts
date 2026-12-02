import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { BotType } from "@/lib/telegram/config";

/** Atomically claim a Telegram update with a lease; failed/expired claims can retry. */
export async function claimProcessedUpdate(botType: BotType, updateId: number): Promise<boolean> {
  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Supabase admin client is not configured");

  const { data, error } = await admin.rpc("claim_processed_update", {
    p_bot_type: botType,
    p_update_id: updateId,
    p_lease_seconds: 90,
  });
  if (error) {
    console.error("[Telegram Idempotency] Claim RPC failed:", error);
    throw new Error("Could not safely claim Telegram update");
  }
  return data === true;
}

/** Mark the update complete after a non-retryable response has been produced. */
export async function completeProcessedUpdate(botType: BotType, updateId: number): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Supabase admin client is not configured");

  const { error } = await admin.rpc("complete_processed_update", {
    p_bot_type: botType,
    p_update_id: updateId,
  });
  if (error) {
    console.error("[Telegram Idempotency] Complete RPC failed:", error);
    throw new Error("Could not complete Telegram update claim");
  }
}

/** Mark the update failed so Telegram can safely retry after the lease is released. */
export async function failProcessedUpdate(
  botType: BotType,
  updateId: number,
  reason?: string
): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin) return;

  const { error } = await admin.rpc("fail_processed_update", {
    p_bot_type: botType,
    p_update_id: updateId,
    p_error: reason?.slice(0, 1000) || "Webhook handler failed",
  });
  if (error) console.error("[Telegram Idempotency] Fail RPC failed:", error);
}

/** Complete normal/4xx responses; release 5xx responses for retry. */
export async function completeProcessedResponse<T extends Response>(
  botType: BotType,
  updateId: number | undefined,
  response: T
): Promise<T> {
  if (updateId === undefined) return response;
  if (response.status >= 500) {
    await failProcessedUpdate(botType, updateId, "HTTP server error");
  } else {
    await completeProcessedUpdate(botType, updateId);
  }
  return response;
}
