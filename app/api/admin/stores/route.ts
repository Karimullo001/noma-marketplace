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

  const { data: decision, error } = await adminClient.rpc("moderate_marketplace_store", {
    p_store_id: parsed.data.store_id,
    p_status: parsed.data.status ?? null,
    p_verification_status: parsed.data.verification_status ?? null,
    p_rejection_reason: parsed.data.rejection_reason ?? null,
  });

  if (error || !decision) {
    console.error("[Admin Stores] Update failed:", error);
    return NextResponse.json({ error: "Do'konni yangilab bo'lmadi" }, { status: 503 });
  }
  if (!decision.found) return NextResponse.json({ error: "Do'kon topilmadi" }, { status: 404 });

  if (decision.changed) {
    await writeAuditLog({
      actorId: guard.ctx.userId,
      actorEmail: guard.ctx.email,
      action: parsed.data.verification_status !== undefined
        ? `STORE_VERIFICATION_${parsed.data.verification_status.toUpperCase()}`
        : parsed.data.status === "suspended" ? "SUSPEND_STORE" : "REACTIVATE_STORE",
      entityType: "store",
      entityId: parsed.data.store_id,
      details: { store_name: decision.name, ...parsed.data },
    });
  }

  const { data: store, error: readError } = await adminClient
    .from("stores")
    .select(STORE_SAFE_COLUMNS)
    .eq("id", parsed.data.store_id)
    .single();
  if (readError || !store) {
    return NextResponse.json({ error: "Do'kon ma'lumotini yuklab bo'lmadi" }, { status: 503 });
  }
  return NextResponse.json({ store });
}
