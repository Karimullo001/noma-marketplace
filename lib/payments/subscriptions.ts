import crypto from "crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { V2_CONFIG } from "@/lib/config";

export interface SubscriptionRow {
  id: string;
  owner_type: "user" | "store";
  owner_id: string;
  kind: "ai_plan" | "seller_plan";
  plan: string;
  status: "active" | "grace" | "expired" | "cancelled";
  period_start: string;
  period_end: string;
  grace_until: string | null;
  pending_plan: string | null;
}

export function generateReferenceCode(): string {
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = crypto.randomBytes(5);
  let out = "NM-";
  for (let i = 0; i < 5; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

/**
 * Pure server-side entitlement check: expired subscriptions NEVER grant access
 * even if cron hasn't run yet.
 */
export function isEntitlementActive(sub: Pick<SubscriptionRow, "status" | "period_end" | "grace_until"> | null, now = new Date()): boolean {
  if (!sub || sub.status === "cancelled" || sub.status === "expired") return false;
  const nowMs = now.getTime();
  const periodEndMs = new Date(sub.period_end).getTime();
  if (periodEndMs > nowMs) return true;
  if (sub.grace_until && new Date(sub.grace_until).getTime() > nowMs) return true;
  return false;
}

export function calculateNewPeriodEnd(
  existing: { status: string; plan: string; period_end: string } | null,
  newPlan: string,
  now = new Date()
): { periodStart: Date; periodEnd: Date } {
  const daysMs = V2_CONFIG.subscriptionPeriodDays * 24 * 3600_000;
  if (
    existing &&
    existing.status === "active" &&
    existing.plan === newPlan &&
    new Date(existing.period_end).getTime() > now.getTime()
  ) {
    return {
      periodStart: now,
      periodEnd: new Date(new Date(existing.period_end).getTime() + daysMs),
    };
  }
  return {
    periodStart: now,
    periodEnd: new Date(now.getTime() + daysMs),
  };
}

export async function getActiveEntitlement(
  ownerType: "user" | "store",
  ownerId: string,
  kind: "ai_plan" | "seller_plan"
): Promise<{ active: boolean; plan: string; subscription: SubscriptionRow | null }> {
  const admin = createAdminSupabaseClient();
  if (!admin) return { active: false, plan: kind === "ai_plan" ? "free" : "start", subscription: null };

  const { data } = await admin
    .from("subscriptions")
    .select("*")
    .eq("owner_type", ownerType)
    .eq("owner_id", ownerId)
    .eq("kind", kind)
    .maybeSingle();

  const sub = (data as SubscriptionRow | null) ?? null;
  if (!isEntitlementActive(sub)) {
    return { active: false, plan: kind === "ai_plan" ? "free" : "start", subscription: sub };
  }
  return { active: true, plan: sub!.plan, subscription: sub };
}
