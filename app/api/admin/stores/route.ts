import { NextResponse } from "next/server";
import { requireRole, writeAuditLog } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { z } from "zod";

const storeAdminActionSchema = z.object({
  store_id: z.string().uuid(),
  status: z.enum(["active", "suspended"]).optional(),
  verification_status: z.enum(["approved", "rejected", "pending", "suspended"]).optional(),
  rejection_reason: z.string().trim().max(500).optional().nullable(),
}).refine(
  (value) => value.status !== undefined || value.verification_status !== undefined,
  { message: "Kamida bitta do'kon holatini tanlang." }
);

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

  const parsed = storeAdminActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Parametrlar noto'g'ri" }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.status !== undefined) patch.status = parsed.data.status;
  if (parsed.data.verification_status !== undefined) {
    patch.verification_status = parsed.data.verification_status;
    patch.rejection_reason = parsed.data.verification_status === "rejected"
      ? (parsed.data.rejection_reason || "Administrator tomonidan rad etildi.")
      : null;
  }

  const { data: store, error } = await adminClient
    .from("stores")
    .update(patch)
    .eq("id", parsed.data.store_id)
    .select("*")
    .single();

  if (error || !store) {
    console.error("[Admin Stores API] Store state update failed:", error?.message || "Not found");
    return NextResponse.json({ error: "Do'kon holatini yangilab bo'lmadi" }, { status: error ? 400 : 404 });
  }

  const notificationTitle = parsed.data.verification_status === "approved"
    ? "Do'koningiz tasdiqlandi"
    : parsed.data.verification_status === "rejected"
      ? "Do'kon arizasi rad etildi"
      : parsed.data.status === "suspended"
        ? "Do'kon faoliyati to'xtatildi"
        : parsed.data.status === "active"
          ? "Do'kon qayta faollashtirildi"
          : "Do'kon holati yangilandi";

  const notificationMessage = parsed.data.verification_status === "approved"
    ? "Do'koningiz tekshiruvdan o'tdi. Endi mahsulotlarni moderatsiyaga yuborishingiz mumkin."
    : parsed.data.verification_status === "rejected"
      ? (parsed.data.rejection_reason || "Do'kon arizasi administrator tomonidan rad etildi.")
      : parsed.data.status === "suspended"
        ? "Administrator do'koningiz faoliyatini vaqtincha to'xtatdi."
        : "Do'koningiz holati administrator tomonidan yangilandi.";

  const { error: notificationError } = await adminClient.from("notifications").insert({
    user_id: store.seller_id,
    title: notificationTitle,
    message: notificationMessage,
    type: "store",
    link: "/sotuvchi",
  });
  if (notificationError) {
    console.error("[Admin Stores API] Notification write failed:", notificationError.message);
  }

  await writeAuditLog({
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.email,
    action: parsed.data.verification_status
      ? `STORE_VERIFICATION_${parsed.data.verification_status.toUpperCase()}`
      : parsed.data.status === "suspended" ? "SUSPEND_STORE" : "REACTIVATE_STORE",
    entityType: "store",
    entityId: store.id,
    details: {
      store_name: store.name,
      status: store.status,
      verification_status: store.verification_status,
      rejection_reason: store.rejection_reason,
    },
  });

  return NextResponse.json({ store });
}
