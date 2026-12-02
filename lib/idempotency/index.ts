import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { BotType } from "@/lib/telegram/config";

export class TelegramIdempotencyUnavailableError extends Error {
  constructor() {
    super("TELEGRAM_IDEMPOTENCY_UNAVAILABLE");
    this.name = "TelegramIdempotencyUnavailableError";
  }
}

/**
 * Atomically records a Telegram update_id in processed_updates.
 * Returns true for a newly claimed update and false for a duplicate.
 * A missing database or non-duplicate database error is fail-closed.
 */
export async function claimProcessedUpdate(
  botType: BotType | "payment",
  updateId: number
): Promise<boolean> {
  const admin = createAdminSupabaseClient();
  if (!admin) {
    throw new TelegramIdempotencyUnavailableError();
  }

  const { error } = await admin.from("processed_updates").insert({
    bot_type: botType,
    update_id: updateId,
  });

  if (error) {
    if (error.code === "23505") return false;

    console.error("[Telegram] Could not claim update idempotency key:", error.message);
    throw new TelegramIdempotencyUnavailableError();
  }

  return true;
}


/**
 * Releases a previously claimed update after a handler failure so Telegram's
 * retry can process it. Successful updates are never released.
 */
export async function releaseProcessedUpdate(
  botType: BotType | "payment",
  updateId: number
): Promise<void> {
  const admin = createAdminSupabaseClient();
  if (!admin) throw new TelegramIdempotencyUnavailableError();

  const { error } = await admin
    .from("processed_updates")
    .delete()
    .eq("bot_type", botType)
    .eq("update_id", updateId);

  if (error) {
    console.error("[Telegram] Could not release failed update claim:", error.message);
    throw new TelegramIdempotencyUnavailableError();
  }
}
