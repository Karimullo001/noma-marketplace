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
    await admin.from("app_settings").upsert({
      key: "cron_last_subscriptions",
      value: { ran_at: new Date().toISOString() },
      updated_at: new Date().toISOString(),
    });
  }

  return NextResponse.json({ ok: true, job: "subscriptions" });
}
