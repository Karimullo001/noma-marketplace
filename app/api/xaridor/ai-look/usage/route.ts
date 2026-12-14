import { NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { getFreeLookBalance } from "@/lib/ai/offers";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getAuthenticatedContext();
  if (!user) {
    return NextResponse.json({
      ok: true, requireAuth: true, plan: "free", remainingTrials: getFreeLookBalance(0),
      monthlyRemaining: 0, packRemaining: 0,
    });
  }
  const admin = createAdminSupabaseClient();
  const result = await admin?.rpc("get_ai_stylist_usage", { p_user_id: user.userId });
  if (!result?.data || result.error) {
    return NextResponse.json({ error: "AI limitini yuklab bo‘lmadi." }, { status: 503 });
  }
  return NextResponse.json({ ok: true, requireAuth: false, ...result.data });
}
