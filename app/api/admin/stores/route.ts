import { NextResponse } from "next/server";
import { requireRole, writeAuditLog } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { z } from "zod";

const storeAdminActionSchema = z.object({
  store_id: z.string().uuid(),
  status: z.enum(["active", "suspended"]).optional(),
  verification_status: z.enum(["approved", "rejected", "pending", "suspended"]).optional(),
  rejection_reason: z.string().trim().max(500).optional().nullable(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  verify_location: z.boolean().optional(),
}).refine(
  (value) =>
    value.status !== undefined ||
    value.verification_status !== undefined ||
    value.lat !== undefined ||
    value.lng !== undefined ||
    value.verify_location === true,
  { message: "Kamida bitta do'kon amalini tanlang." }
).refine(
  (value) => (value.lat === undefined) === (value.lng === undefined),
  { message: "Kenglik va uzunlik koordinatalarini birga kiriting." }
).refine(
  (value) => value.verify_location !== true || (value.lat !== undefined && value.lng !== undefined),
  { message: "Manzilni tasdiqlash uchun xarita koordinatalari kerak." }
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

  const { data: currentStore, error: lookupError } = await adminClient
    .from("stores")
    .select("id, seller_id, name, status, verification_status, lat, lng, location_verified_at")
    .eq("id", parsed.data.store_id)
    .maybeSingle();

  if (lookupError) {
    console.error("[Admin Stores API] Store lookup failed:", lookupError.message);
    return NextResponse.json({ error: "Do'konni tekshirib bo'lmadi" }, { status: 500 });
  }
  if (!currentStore) return NextResponse.json({ error: "Do'kon topilmadi" }, { status: 404 });

  const patch: Record<string, unknown> = {};
  if (parsed.data.status !== undefined) patch.status = parsed.data.status;
  if (parsed.data.verification_status !== undefined) {
    patch.verification_status = parsed.data.verification_status;
    patch.rejection_reason = parsed.data.verification_status === "rejected"
      ? (parsed.data.rejection_reason || "Administrator tomonidan rad etildi.")
      : null;
  }

  if (parsed.data.lat !== undefined && parsed.data.lng !== undefined) {
    patch.lat = parsed.data.lat;
    patch.lng = parsed.data.lng;
    // Coordinates are untrusted until an administrator explicitly verifies them.
    patch.location_verified_at = parsed.data.verify_location ? new Date().toISOString() : null;
  }

  const locationChanged = parsed.data.lat !== undefined && parsed.data.lng !== undefined;
  const hasVerifiedLocation = locationChanged
    ? parsed.data.verify_location === true
    : (currentStore.lat !== null && currentStore.lng !== null && currentStore.location_verified_at !== null);

  if (parsed.data.verification_status === "approved" && !hasVerifiedLocation) {
    return NextResponse.json(
      { error: "Do'konni tasdiqlashdan oldin xaritadagi manzil koordinatalarini tekshirib, tasdiqlang." },
      { status: 409 }
    );
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "Yangilanadigan qiymat topilmadi." }, { status: 400 });
  }

  const { data: store, error } = await adminClient
    .from("stores")
    .update(patch)
    .eq("id", parsed.data.store_id)
    .select("*")
    .single();

  if (error || !store) {
    console.error("[Admin Stores API] Store update failed:", error?.message || "Not found");
    return NextResponse.json({ error: "Do'kon ma'lumotlarini yangilab bo'lmadi" }, { status: error ? 400 : 404 });
  }

  const stateChanged = parsed.data.status !== undefined || parsed.data.verification_status !== undefined;
  if (stateChanged) {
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
      ? "Do'koningiz tekshiruvdan o'tdi. Endi mahsulotlaringiz moderatsiyadan so'ng xaridorlarga ko'rinadi."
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
  }

  await writeAuditLog({
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.email,
    action: parsed.data.verify_location
      ? "VERIFY_STORE_LOCATION"
      : parsed.data.verification_status
        ? `STORE_VERIFICATION_${parsed.data.verification_status.toUpperCase()}`
        : parsed.data.status === "suspended" ? "SUSPEND_STORE" : "REACTIVATE_STORE",
    entityType: "store",
    entityId: store.id,
    details: {
      store_name: store.name,
      status: store.status,
      verification_status: store.verification_status,
      location_verified: Boolean(store.location_verified_at),
      lat: store.lat,
      lng: store.lng,
      rejection_reason: store.rejection_reason,
    },
  });

  return NextResponse.json({ store });
}
