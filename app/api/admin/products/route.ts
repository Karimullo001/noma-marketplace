import { NextResponse } from "next/server";
import { requireRole, writeAuditLog } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { z } from "zod";

const adminProductSchema = z.object({
  product_id: z.string().uuid(),
  action: z.enum(["approve", "reject", "deactivate", "activate", "delete"]),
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

  const { product_id, action } = parsed.data;
  if (action === "delete") {
    const { error } = await adminClient.from("products").delete().eq("id", product_id);
    if (error) return NextResponse.json({ error: "Mahsulotni o'chirib bo'lmadi" }, { status: 400 });
  } else {
    const update: Record<string, unknown> = {};
    if (action === "approve") {
      update.moderation_status = "approved";
      update.moderation_reason = null;
      update.is_active = true;
    } else if (action === "reject") {
      update.moderation_status = "rejected";
      update.moderation_reason = "Administrator tomonidan rad etildi";
      update.is_active = false;
    } else {
      update.is_active = action === "activate";
    }
    const { error } = await adminClient.from("products").update(update).eq("id", product_id);
    if (error) return NextResponse.json({ error: "Mahsulotni yangilab bo'lmadi" }, { status: 400 });
  }

  await writeAuditLog({
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.email,
    action: `PRODUCT_${action.toUpperCase()}`,
    entityType: "product",
    entityId: product_id,
  });

  return NextResponse.json({ success: true });
}
