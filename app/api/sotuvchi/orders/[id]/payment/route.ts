import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const paymentUpdateSchema = z.object({
  status: z.literal("paid_to_seller"),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const guard = await requireRole(["seller"]);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov." }, { status: 400 });
  }

  const parsed = paymentUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "To'lov holati noto'g'ri." }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    return NextResponse.json({ error: "To'lov xizmati vaqtincha mavjud emas." }, { status: 503 });
  }

  const { data: order, error: orderError } = await admin
    .from("orders")
    .select("id, customer_id, status, payment_status, payment_method, store_id")
    .eq("id", id)
    .maybeSingle();

  if (orderError) {
    console.error("[Seller Payment API] Order lookup failed:", orderError.message);
    return NextResponse.json({ error: "Buyurtmani tekshirib bo'lmadi." }, { status: 503 });
  }
  if (!order) return NextResponse.json({ error: "Buyurtma topilmadi." }, { status: 404 });

  const { data: store, error: storeError } = await admin
    .from("stores")
    .select("seller_id")
    .eq("id", order.store_id)
    .maybeSingle();

  if (storeError) {
    console.error("[Seller Payment API] Store ownership lookup failed:", storeError.message);
    return NextResponse.json({ error: "Do'kon egaligini tekshirib bo'lmadi." }, { status: 503 });
  }
  if (!store || store.seller_id !== guard.ctx.userId) {
    return NextResponse.json({ error: "Bu buyurtma sizning do'koningizga tegishli emas." }, { status: 403 });
  }

  if (order.status !== "delivered") {
    return NextResponse.json(
      { error: "To'lov faqat xaridor buyurtmani olganidan keyin tasdiqlanadi." },
      { status: 409 }
    );
  }

  if (!["cash_on_delivery", "card_on_delivery"].includes(order.payment_method)) {
    return NextResponse.json(
      { error: "Online to'lovlar gateway tasdig'i orqali yakunlanadi. Seller qo'lda paid belgilay olmaydi." },
      { status: 409 }
    );
  }

  if (["refunded", "disputed"].includes(order.payment_status)) {
    return NextResponse.json(
      { error: "Bahsli yoki qaytarilgan to'lovni oddiy tasdiqlash orqali o'zgartirib bo'lmaydi." },
      { status: 409 }
    );
  }

  const { data: result, error: transitionError } = await admin.rpc("transition_payment", {
    p_order_id: id,
    p_actor_id: guard.ctx.userId,
    p_to_payment_status: parsed.data.status,
  });

  if (transitionError) {
    console.error("[Seller Payment API] Payment transition failed:", transitionError.message);
    return NextResponse.json({ error: "To'lovni tasdiqlab bo'lmadi. Qayta urinib ko'ring." }, { status: 503 });
  }

  if (!result?.success) {
    const status = result?.code === "forbidden" ? 403 : result?.code === "invalid_transition" ? 409 : 400;
    return NextResponse.json({ error: result?.message || "To'lov holatini yangilab bo'lmadi." }, { status });
  }

  if (!result.idempotent_replay) {
    const { error: notificationError } = await admin.from("notifications").insert({
      user_id: order.customer_id,
      title: "To'lov holati yangilandi",
      message: "Sotuvchi buyurtma bo'yicha to'lovni qabul qilingan deb tasdiqladi.",
      type: "payment",
      link: "/xaridor/buyurtmalar",
    });
  
    if (notificationError) {
      console.error("[Seller Payment API] Customer notification failed:", notificationError.message);
    }
  }

  return NextResponse.json({
    success: true,
    status: result.status,
    idempotent_replay: Boolean(result.idempotent_replay),
  });
}
