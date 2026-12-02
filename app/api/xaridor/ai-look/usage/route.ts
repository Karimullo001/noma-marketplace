import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { V2_CONFIG } from "@/lib/config";
import type { AiPlanTier } from "@/lib/ai/models";

export const dynamic = "force-dynamic";

function activePlan(
  subscription: { plan: string; status: string; period_end: string; grace_until: string | null } | null
): AiPlanTier {
  if (!subscription) return "free";
  const now = Date.now();
  const inPeriod = Date.parse(subscription.period_end) > now;
  const inGrace = Boolean(subscription.grace_until && Date.parse(subscription.grace_until) > now);
  if (!["active", "grace"].includes(subscription.status) || (!inPeriod && !inGrace)) return "free";
  return subscription.plan === "standard" || subscription.plan === "pro" || subscription.plan === "specialist"
    ? subscription.plan
    : "free";
}

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    if (!supabase) return NextResponse.json({ ok: false, error: "Auth xizmati sozlanmagan." }, { status: 503 });

    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return NextResponse.json({
        ok: true,
        requireAuth: true,
        usedCount: 0,
        freeLimit: V2_CONFIG.aiFreeTrialLooks,
        remainingTrials: V2_CONFIG.aiFreeTrialLooks,
      });
    }

    const admin = createAdminSupabaseClient();
    if (!admin) {
      return NextResponse.json({ ok: false, error: "Quota ma'lumotlarini tekshirish xizmati mavjud emas." }, { status: 503 });
    }

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("telegram_id")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (profileError || !profile) {
      console.error("[AI Look Usage] Profile lookup failed:", profileError?.message || "Profile not found");
      return NextResponse.json({ ok: false, error: "Profil ma'lumotlarini tekshirib bo'lmadi." }, { status: 503 });
    }

    const balanceId = `user:${authData.user.id}`;
    const { data: balance, error: balanceError } = await admin
      .from("ai_look_balances")
      .select("trial_remaining, monthly_used, monthly_period_end, daily_used, daily_date, pack_remaining")
      .eq("telegram_id", balanceId)
      .maybeSingle();
    if (balanceError) {
      console.error("[AI Look Usage] Balance lookup failed:", balanceError.message);
      return NextResponse.json({ ok: false, error: "AI limitini tekshirib bo'lmadi." }, { status: 503 });
    }

    let plan: AiPlanTier = "free";
    let subscription: { plan: string; status: string; period_end: string; grace_until: string | null } | null = null;
    if (profile.telegram_id) {
      const { data, error: subscriptionError } = await admin
        .from("subscriptions")
        .select("plan, status, period_end, grace_until")
        .eq("owner_type", "user")
        .eq("owner_id", profile.telegram_id)
        .eq("kind", "ai_plan")
        .maybeSingle();
      if (subscriptionError) {
        console.error("[AI Look Usage] Subscription lookup failed:", subscriptionError.message);
        return NextResponse.json({ ok: false, error: "Obuna holatini tekshirib bo'lmadi." }, { status: 503 });
      }
      subscription = data;
      plan = activePlan(subscription);
    }

    const trialRemaining = Number(balance?.trial_remaining ?? V2_CONFIG.aiFreeTrialLooks);
    const planConfig = plan === "free" ? null : V2_CONFIG.aiPlans[plan];
    const monthlyUsed = planConfig && subscription?.period_end === balance?.monthly_period_end
      ? Number(balance?.monthly_used || 0)
      : 0;
    const monthlyRemaining = planConfig
      ? Math.max(0, Math.min(
          planConfig.monthlyLimit - monthlyUsed,
          planConfig.dailyCap - (
            balance?.daily_date === new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Tashkent" })
              ? Number(balance?.daily_used || 0)
              : 0
          )
        ))
      : 0;

    return NextResponse.json({
      ok: true,
      requireAuth: false,
      plan,
      usedCount: balance ? Math.max(0, V2_CONFIG.aiFreeTrialLooks - trialRemaining) : 0,
      freeLimit: V2_CONFIG.aiFreeTrialLooks,
      remainingTrials: trialRemaining,
      remainingQuota: planConfig
        ? monthlyRemaining + Number(balance?.pack_remaining || 0)
        : trialRemaining,
    });
  } catch (err: unknown) {
    console.error("[AI Look Usage] Error:", err);
    return NextResponse.json(
      { ok: false, error: "AI limitini tekshirishda server xatoligi yuz berdi." },
      { status: 500 }
    );
  }
}
