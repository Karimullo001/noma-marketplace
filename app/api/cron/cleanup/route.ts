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
  if (admin) {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
    await admin.from("processed_updates").delete().lt("created_at", sevenDaysAgo);
    await admin.from("telegram_callback_taps").delete().lt("expires_at", new Date().toISOString());

    await admin.from("app_settings").upsert({
      key: "cron_last_cleanup",
      value: { ran_at: new Date().toISOString() },
      updated_at: new Date().toISOString(),
    });
  }

  return NextResponse.json({ ok: true, job: "cleanup" });
}
