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

  const action = parsed.data.action;
  let errorMessage: string | null = null;

  if (action === "delete") {
    const { error } = await adminClient
      .from("products")
      .delete()
      .eq("id", parsed.data.product_id);
    errorMessage = error?.message ?? null;
  } else {
    const patch = action === "approve"
      ? { moderation_status: "approved", moderation_reason: null, is_active: true, hidden_due_to_reports: false }
      : action === "reject"
        ? { moderation_status: "rejected", moderation_reason: parsed.data.reason || "Administrator tomonidan rad etildi.", is_active: false }
        : action === "activate"
          ? { is_active: true, moderation_status: "approved", moderation_reason: null }
          : { is_active: false };

    const { error } = await adminClient
      .from("products")
      .update(patch)
      .eq("id", parsed.data.product_id);
    errorMessage = error?.message ?? null;
  }

  if (errorMessage) {
    console.error("[Admin Products API] Product moderation failed:", errorMessage);
    return NextResponse.json({ error: "Mahsulot holatini yangilab bo'lmadi" }, { status: 400 });
  }

  await writeAuditLog({
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.email,
    action: `PRODUCT_${action.toUpperCase()}`,
    entityType: "product",
    entityId: parsed.data.product_id,
    details: { reason: parsed.data.reason || null },
  });

  return NextResponse.json({ success: true });
}
