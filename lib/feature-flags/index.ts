import crypto from "crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function isFeatureEnabled(key: string, seed?: string | number): Promise<boolean> {
  const admin = createAdminSupabaseClient();
  if (!admin) return false;

  const { data, error } = await admin
    .from("feature_flags")
    .select("enabled, rollout_pct")
    .eq("key", key)
    .maybeSingle();

  if (error || !data || !data.enabled) return false;

  const pct = typeof data.rollout_pct === "number" ? data.rollout_pct : 100;
  if (pct >= 100) return true;
  if (pct <= 0) return false;
  if (seed === undefined) return false;

  const hash = crypto.createHash("sha256").update(`${key}:${String(seed)}`).digest();
  const bucket = hash.readUInt16BE(0) % 100;
  return bucket < pct;
}
