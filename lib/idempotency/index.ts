import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { BotType } from "@/lib/telegram/config";

/**
 * Atomically records a Telegram update_id in processed_updates.
 * Returns true if this is a NEW update (claimed), false if duplicate.
 */
export async function claimProcessedUpdate(
  botType: BotType | "payment",
  updateId: number
): Promise<boolean> {
  const admin = createAdminSupabaseClient();
  if (!admin) return true;

  const { error } = await admin.from("processed_updates").insert({
    bot_type: botType,
    update_id: updateId,
  });

  if (error) {
    // 23505 = unique_violation -> already processed
    if (error.code === "23505") {
      return false;
    }
    // Fail-open if table does not exist yet during early rollout
    return true;
  }

  return true;
}
