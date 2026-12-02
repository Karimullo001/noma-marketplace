import { NextResponse } from "next/server";
import { APP_CONFIG, getAuthProviderStatus, isServiceRoleConfigured, isTelegramConfigured } from "@/lib/config";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { getBotToken, type BotType } from "@/lib/telegram/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function checkBotGetMe(botType: BotType): Promise<{ configured: boolean; ok: boolean }> {
  const token = getBotToken(botType);
  if (!token) return { configured: false, ok: false };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
      signal: AbortSignal.timeout(4000),
    });
    const data = (await res.json()) as { ok?: boolean };
    return { configured: true, ok: Boolean(data.ok) };
  } catch {
    return { configured: true, ok: false };
  }
}

export async function GET() {
  const auth = getAuthProviderStatus();
  const admin = createAdminSupabaseClient();

  let dbOk = false;
  let oldestOutboxAgeSec: number | null = null;
  let failedJobsCount = 0;
  const cronTimes: Record<string, unknown> = {};

  if (admin) {
    try {
      const [dbPing, outboxRes, jobsRes, cronRes] = await Promise.all([
        admin.from("profiles").select("id").limit(1),
        admin
          .from("notifications_outbox")
          .select("created_at")
          .in("status", ["pending", "failed"])
          .order("created_at", { ascending: true })
          .limit(1),
        admin
          .from("jobs")
          .select("id", { count: "exact", head: true })
          .in("status", ["failed", "dead"]),
        admin
          .from("app_settings")
          .select("key, value")
          .in("key", ["cron_last_worker", "cron_last_subscriptions", "cron_last_cleanup", "cron_last_reports"]),
      ]);

      dbOk = !dbPing.error;
      if (outboxRes.data?.[0]?.created_at) {
        oldestOutboxAgeSec = Math.max(
          0,
          Math.floor((Date.now() - new Date(outboxRes.data[0].created_at).getTime()) / 1000)
        );
      }
      failedJobsCount = jobsRes.count ?? 0;
      if (cronRes.data) {
        for (const row of cronRes.data) {
          cronTimes[row.key] = row.value;
        }
      }
    } catch {
      dbOk = false;
    }
  }

  const [customerBot, sellerBot, adminBot] = await Promise.all([
    checkBotGetMe("customer"),
    checkBotGetMe("seller"),
    checkBotGetMe("admin"),
  ]);

  return NextResponse.json({
    status: dbOk ? "ok" : "degraded",
    app: APP_CONFIG.brandName,
    city: APP_CONFIG.defaultCity,
    currency: APP_CONFIG.currency,
    timezone: APP_CONFIG.timezone,
    db: { ok: dbOk },
    outbox: { oldestPendingAgeSec: oldestOutboxAgeSec },
    jobs: { failedOrDeadCount: failedJobsCount },
    cron: cronTimes,
    bots: { customer: customerBot, seller: sellerBot, admin: adminBot },
    integrations: {
      supabase: auth.supabaseReady,
      serviceRole: isServiceRoleConfigured(),
      telegramBot: isTelegramConfigured(),
      googleAuth: auth.google,
      appleAuth: auth.apple,
      smsAuth: auth.sms,
    },
  });
}
