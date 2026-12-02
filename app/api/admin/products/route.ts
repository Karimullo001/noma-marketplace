import { NextResponse } from "next/server";
import { requireRole, writeAuditLog } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { z } from "zod";

const adminProductSchema = z.object({
  product_id: z.string().uuid(),
  action: z.enum(["deactivate", "activate", "approve", "reject", "delete"]),
  reason: z.string().trim().max(500).optional().nullable(),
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

  const parsed = adminProductSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Parametrlar noto'g'ri" }, { status: 400 });

  const { data: product, error: lookupError } = await adminClient
    .from("products")
    .select("id, name, store_id")
    .eq("id", parsed.data.product_id)
    .maybeSingle();

  if (lookupError) {
    console.error("[Admin Products API] Product lookup failed:", lookupError.message);
    return NextResponse.json({ error: "Mahsulotni tekshirib bo'lmadi" }, { status: 500 });
  }
  if (!product) return NextResponse.json({ error: "Mahsulot topilmadi" }, { status: 404 });

  const action = parsed.data.action;
  let mutationError: string | null = null;
  let changed = false;

  if (action === "delete") {
    const { data: deleted, error } = await adminClient
      .from("products")
      .delete()
      .eq("id", parsed.data.product_id)
      .select("id")
      .maybeSingle();
    mutationError = error?.message ?? null;
    changed = Boolean(deleted);
  } else {
    const patch = action === "approve"
      ? { moderation_status: "approved", moderation_reason: null, is_active: true, hidden_due_to_reports: false }
      : action === "reject"
        ? {
            moderation_status: "rejected",
            moderation_reason: parsed.data.reason || "Administrator tomonidan rad etildi.",
            is_active: false,
          }
        : action === "activate"
          ? { is_active: true, moderation_status: "approved", moderation_reason: null, hidden_due_to_reports: false }
          : { is_active: false };

    const { data: updated, error } = await adminClient
      .from("products")
      .update(patch)
      .eq("id", parsed.data.product_id)
      .select("id")
      .maybeSingle();
    mutationError = error?.message ?? null;
    changed = Boolean(updated);
  }

  if (mutationError) {
    console.error("[Admin Products API] Product moderation failed:", mutationError);
    return NextResponse.json({ error: "Mahsulot holatini yangilab bo'lmadi" }, { status: 400 });
  }
  if (!changed) return NextResponse.json({ error: "Mahsulot topilmadi yoki o'zgartirilmadi" }, { status: 404 });

  if (action === "approve" || action === "activate" || action === "reject") {
    const { data: store, error: storeLookupError } = await adminClient
      .from("stores")
      .select("seller_id")
      .eq("id", product.store_id)
      .maybeSingle();

    if (storeLookupError) {
      console.error("[Admin Products API] Seller notification lookup failed:", storeLookupError.message);
    } else if (store?.seller_id) {
      const approved = action !== "reject";
      const { error: notificationError } = await adminClient.from("notifications").insert({
        user_id: store.seller_id,
        title: approved ? "Mahsulotingiz tasdiqlandi" : "Mahsulotingiz rad etildi",
        message: approved
          ? `“${product.name}” mahsuloti NOMA moderatsiyasidan o'tdi.`
          : (parsed.data.reason || `“${product.name}” mahsuloti moderatsiya talablariga mos kelmadi.`),
        type: "product",
        link: "/sotuvchi/mahsulotlar",
      });
      if (notificationError) {
        console.error("[Admin Products API] Seller notification insert failed:", notificationError.message);
      }
    }
  }

  await writeAuditLog({
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.email,
    action: `PRODUCT_${action.toUpperCase()}`,
    entityType: "product",
    entityId: parsed.data.product_id,
    details: { product_name: product.name, reason: parsed.data.reason || null },
  });

  return NextResponse.json({ success: true });
}
