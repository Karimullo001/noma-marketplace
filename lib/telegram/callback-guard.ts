import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { BotType } from "./config";

export async function claimCallbackTap(
  bot: BotType,
  updateId: number,
  chatId: string | number,
  messageId: number | undefined,
  data: string | undefined
): Promise<boolean> {
  if (!messageId || !data) return true;

  const admin = createAdminSupabaseClient();
  if (!admin) throw new Error("Supabase admin client is not configured");
  const { data: claimed, error } = await admin.rpc("claim_telegram_callback", {
    p_bot_type: bot,
    p_chat_id: String(chatId),
    p_message_id: messageId,
    p_callback_data: data,
    p_update_id: updateId,
  });
  if (error) throw new Error("Could not safely claim Telegram callback");
  return claimed === true;
}
