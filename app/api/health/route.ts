import { NextResponse } from "next/server";
import { APP_CONFIG, getAuthProviderStatus, isServiceRoleConfigured, isTelegramConfigured } from "@/lib/config";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { TELEGRAM_CONFIG, getBotToken, type BotType } from "@/lib/telegram/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function checkBotGetMe(botType: BotType) {
  const token = getBotToken(botType);
  if (!token) return { configured: false, ok: false };
  try {
    const query = async (method: string) => {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        cache: "no-store", signal: AbortSignal.timeout(5000),
      });
      return res.json();
    };
    const [identity, hook] = await Promise.all([query("getMe"), query("getWebhookInfo")]);
    const webhook = hook.ok && hook.result?.url === new URL(`/api/telegram/${botType}/webhook`, TELEGRAM_CONFIG.siteUrl).href;
    const recentError = Number(hook.result?.last_error_date) * 1000 > Date.now() - 300000;
    const username = TELEGRAM_CONFIG[(botType + "BotUsername") as keyof typeof TELEGRAM_CONFIG];
    const matched = Boolean(identity.ok && identity.result?.username?.toLowerCase() === String(username).toLowerCase());
    return { configured: true, ok: matched && webhook && !recentError, matched, webhook, recentError, pending: hook.result?.pending_update_count };
  } catch {
    return { configured: true, ok: false };
  }
}

export async function GET() {
  const auth = getAuthProviderStatus();
  const admin = createAdminSupabaseClient(true);

  let dbOk = false;
  let oldestOutboxAgeSec: number | null = null;
  let failedJobsCount: number | null = null;
  let pendingOutboxCount: number | null = null;
  let metricsOk = false;
  const cronTimes: Record<string, unknown> = {};

  if (admin) {
    try {
      const [dbPing, outboxRes, jobsRes, cronRes] = await Promise.all([
        admin.from("profiles").select("id").limit(1),
        admin
          .from("notifications_outbox")
          .select("created_at", { count: "exact" })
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
      metricsOk = !(outboxRes.error || jobsRes.error || cronRes.error);
      pendingOutboxCount = outboxRes.count ?? null;
      if (outboxRes.data?.[0]?.created_at) {
        oldestOutboxAgeSec = Math.max(
          0,
          Math.floor((Date.now() - new Date(outboxRes.data[0].created_at).getTime()) / 1000)
        );
      }
      failedJobsCount = jobsRes.count ?? null;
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
    status: dbOk && metricsOk && customerBot.ok && sellerBot.ok && adminBot.ok ? "ok" : "degraded",
    app: APP_CONFIG.brandName,
    city: APP_CONFIG.defaultCity,
    currency: APP_CONFIG.currency,
    timezone: APP_CONFIG.timezone,
    db: { ok: dbOk },
    outbox: { pendingCount: pendingOutboxCount, oldestPendingAgeSec: oldestOutboxAgeSec },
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
  }, { headers: { "Cache-Control": "private, no-store" } });
}
