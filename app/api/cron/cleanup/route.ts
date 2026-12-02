import { NextRequest, NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/telegram/config";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  if (!verifyCronSecret(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    console.error("[Cron Cleanup] Service-role Supabase client is unavailable.");
    return NextResponse.json({ error: "Cleanup database client unavailable" }, { status: 503 });
  }

  const now = Date.now();
  const processedUpdatesCutoff = new Date(now - 7 * 24 * 3600_000).toISOString();
  const checkoutIdempotencyCutoff = new Date(now - 30 * 24 * 3600_000).toISOString();
  const ranAt = new Date(now).toISOString();

  const [updatesResult, checkoutResult] = await Promise.all([
    admin.from("processed_updates").delete().lt("created_at", processedUpdatesCutoff),
    admin.from("checkout_idempotency").delete().lt("created_at", checkoutIdempotencyCutoff),
  ]);

  if (updatesResult.error || checkoutResult.error) {
    console.error("[Cron Cleanup] Cleanup deletion failed:", {
      processedUpdates: updatesResult.error?.message,
      checkoutIdempotency: checkoutResult.error?.message,
    });
    return NextResponse.json({ error: "Cleanup deletion failed" }, { status: 503 });
  }

  const { error: heartbeatError } = await admin.from("app_settings").upsert({
    key: "cron_last_cleanup",
    value: {
      ran_at: ranAt,
      processed_updates_before: processedUpdatesCutoff,
      checkout_idempotency_before: checkoutIdempotencyCutoff,
    },
    updated_at: ranAt,
  });

  if (heartbeatError) {
    console.error("[Cron Cleanup] Heartbeat write failed:", heartbeatError.message);
    return NextResponse.json({ error: "Cleanup heartbeat failed" }, { status: 503 });
  }

  return NextResponse.json({
    ok: true,
    job: "cleanup",
    retention_days: { processed_updates: 7, checkout_idempotency: 30 },
  });
}
