import { STORE_SAFE_COLUMNS } from "@/lib/payments/store-safe-columns";
import { NextResponse } from "next/server";
import { requireRole, writeAuditLog } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { z } from "zod";

const storeStatusSchema = z.object({
  store_id: z.string().uuid(),
  status: z.enum(["active", "suspended"]).optional(),
  verification_status: z.enum(["pending", "approved", "rejected", "suspended"]).optional(),
  rejection_reason: z.string().trim().max(500).optional(),
}).refine((value) => value.status !== undefined || value.verification_status !== undefined, {
  message: "Do'kon holati yoki tekshiruv holatini kiriting",
});

export async function PATCH(request: Request) {
  const guard = await requireRole(["admin"]);
  if (!guard.ok) return guard.response;

  const adminClient = createAdminSupabaseClient();
  if (!adminClient) return NextResponse.json({ error: "Server bazasi sozlanmagan" }, { status: 503 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const parsed = storeStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Parametrlar noto'g'ri" }, { status: 400 });
  }

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (parsed.data.status !== undefined) update.status = parsed.data.status;
  if (parsed.data.verification_status !== undefined) update.verification_status = parsed.data.verification_status;
  if (parsed.data.rejection_reason !== undefined) update.rejection_reason = parsed.data.rejection_reason;
  if (parsed.data.verification_status === "approved") update.rejection_reason = null;

  const { data: store, error } = await adminClient
    .from("stores")
    .update(update)
    .eq("id", parsed.data.store_id)
    .select(STORE_SAFE_COLUMNS)
    .single();

  if (error || !store) {
    console.error("[Admin Stores] Update failed:", error);
    return NextResponse.json({ error: "Do'konni yangilab bo'lmadi" }, { status: 400 });
  }

  if (parsed.data.status !== undefined) {
    await adminClient.from("notifications").insert({
      user_id: store.seller_id,
      title: parsed.data.status === "suspended" ? "Do'kon faoliyati to'xtatildi" : "Do'kon qayta faollashtirildi",
      message: parsed.data.status === "suspended"
        ? "Administrator do'koningizni vaqtincha to'xtatdi."
        : "Do'koningiz qayta faollashtirildi.",
      type: "store",
      link: "/sotuvchi",
    });
  }

  if (parsed.data.verification_status !== undefined) {
    const approved = parsed.data.verification_status === "approved";
    await adminClient.from("notifications").insert({
      user_id: store.seller_id,
      title: approved ? "Do'kon tasdiqlandi" : "Do'kon tekshiruv holati yangilandi",
      message: approved
        ? "Do'koningiz NOMA tomonidan tasdiqlandi."
        : parsed.data.rejection_reason || "Do'koningiz tekshiruv holati yangilandi.",
      type: "store",
      link: "/sotuvchi",
    });
  }

  await writeAuditLog({
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.email,
    action: parsed.data.verification_status !== undefined
      ? `STORE_VERIFICATION_${parsed.data.verification_status.toUpperCase()}`
      : parsed.data.status === "suspended" ? "SUSPEND_STORE" : "REACTIVATE_STORE",
    entityType: "store",
    entityId: store.id,
    details: { store_name: store.name, ...parsed.data },
  });

  return NextResponse.json({ store });
}
