import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { decryptSensitive } from "@/lib/crypto";

export const factorCookie = "noma_admin_factor";

export async function adminVerified(id: string, bot = false) {
  const db = createAdminSupabaseClient(true);
  if (!db) return false;
  const { data } = await db.from("admin_users").select("last_factor_step,verified_until")
    .eq("telegram_id",id).eq("is_active",true).eq("totp_enabled",true).maybeSingle();
  if (!data || !(Date.parse(data.verified_until)>Date.now())) return false;
  if (bot) return true;
  try {
    const [version,body] = (cookies().get(factorCookie)?.value || "").split(".");
    return !!body && decryptSensitive(body,version) === factorValue(id,data.last_factor_step);
  } catch { return false; }
}

export function factorValue(id: string, step: number) {
  return createHash("sha256").update("noma-admin:"+id+":"+step).digest("hex");
}
