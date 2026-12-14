import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { transferChangeSchema } from "@/lib/payments/transfer";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const access = await requireUser();
  if (!access.ok) return access.response;
  const change = transferChangeSchema.safeParse(await request.json().catch(() => null));
  if (!z.string().uuid().safeParse(params.id).success || !change.success) {
    return NextResponse.json({ error: "Buyurtma, summa yoki bank operatsiyasi raqami noto‘g‘ri." }, { status: 400 });
  }
  const { action, amount, reference, claimId } = change.data;
  if (action !== "submit" && access.ctx.profile.role !== "seller") {
    return NextResponse.json({ error: "Faqat do‘kon sotuvchisi kirimni tekshira oladi." }, { status: 403 });
  }
  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "To‘lov xizmati vaqtincha mavjud emas." }, { status: 503 });
  const { data, error } = await admin.rpc("review_order_transfer", {
    p_order: params.id, p_actor: access.ctx.userId, p_action: action, p_amount: amount, p_reference: reference, p_claim: claimId,
  });
  if (error) return NextResponse.json({ error: "To‘lov holatini tekshirib bo‘lmadi. Qayta urinib ko‘ring." }, { status: 503 });
  if (!data?.ok) return NextResponse.json({ error: "Buyurtma holati, summa yoki operatsiya raqami mos kelmadi. Buyurtmani yangilang." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
