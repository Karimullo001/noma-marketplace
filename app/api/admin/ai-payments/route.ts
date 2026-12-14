import { NextResponse } from "next/server";
import { computeBlindIndex } from "@/lib/crypto";
import { getAiPaymentDetails } from "@/lib/payments/ai-receipts";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const decision = z.discriminatedUnion("action", [
  z.object({ id: z.string().uuid(), action: z.literal("approve"), received: z.number().int().positive(), reference: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{5,64}$/) }),
  z.object({ id: z.string().uuid(), action: z.literal("reject"), reason: z.string().trim().min(3).max(300) }),
]);

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;
  const parsed = decision.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Qaror ma’lumotlari noto‘g‘ri." }, { status: 400 });

  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "To‘lov xizmati vaqtincha mavjud emas." }, { status: 503 });
  const actor = String(guard.ctx.profile.telegram_id);
  const input = parsed.data;
  if (input.action === "reject") {
    const { data, error } = await admin.rpc("reject_ai_stylist_payment", {
      p_request_id: input.id, p_admin_id: actor, p_reason: input.reason,
    });
    if (error) return NextResponse.json({ error: "Qarorni saqlab bo‘lmadi." }, { status: 503 });
    return data ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "So‘rov allaqachon ko‘rib chiqilgan." }, { status: 409 });
  }

  const legacyCard = getAiPaymentDetails();
  const { data, error } = await admin.rpc("confirm_web_subscription_transfer", {
    p_request: input.id, p_actor: actor, p_amount: input.received, p_reference: input.reference,
    p_legacy_recipient: legacyCard ? computeBlindIndex(legacyCard.cardNumber) : null,
  });
  if (error) return NextResponse.json({ error: "To‘lovni tasdiqlab bo‘lmadi." }, { status: 503 });
  if (!data?.success) return NextResponse.json({
    error: data?.reason === "duplicate_reference" ? "Ushbu bank operatsiyasi allaqachon hisobga olingan." : data?.reason === "wrong_amount" ? "Olingan summa so‘rov summasiga mos kelmadi." : "To‘lov tasdiqlanmadi. So‘rov holatini tekshiring.",
  }, { status: 409 });
  return NextResponse.json({ ok: true });
}
