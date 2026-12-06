import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { reviewCreateSchema } from "@/lib/validation/schemas";
import { isReviewEligible } from "@/lib/review-eligibility";

export async function POST(request: Request) {
  const guard = await requireRole(["customer", "seller", "admin"]);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const parsed = reviewCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Sharh ma'lumotlari noto'g'ri" },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();
  const { data: order, error: orderError } = await supabase!
    .from("orders")
    .select("id, store_id, status")
    .eq("id", parsed.data.order_id)
    .eq("customer_id", guard.ctx.userId)
    .maybeSingle();

  if (orderError) {
    console.error("[Review] Order lookup failed:", orderError);
    return NextResponse.json({ error: "Buyurtmani tekshirib bo'lmadi. Qayta urinib ko'ring." }, { status: 503 });
  }

  if (!order || order.status !== "delivered") {
    return NextResponse.json(
      { error: "Sharh qoldirish uchun buyurtma yetkazib berilgan bo'lishi kerak." },
      { status: 400 }
    );
  }

  // Keep the API guard explicit even though the database RLS policy also checks
  // order_items. A delivered order is not sufficient: it must contain this product.
  const { data: purchasedItem, error: itemError } = await supabase!
    .from("order_items")
    .select("id")
    .eq("order_id", order.id)
    .eq("product_id", parsed.data.product_id)
    .limit(1)
    .maybeSingle();

  if (itemError) {
    console.error("[Review] Purchased product lookup failed:", itemError);
    return NextResponse.json({ error: "Xarid qilingan mahsulotni tekshirib bo'lmadi." }, { status: 503 });
  }

  if (!isReviewEligible(order.status, Boolean(purchasedItem))) {
    return NextResponse.json(
      { error: "Faqat shu yetkazilgan buyurtmada xarid qilingan mahsulotga sharh qoldirish mumkin." },
      { status: 400 }
    );
  }

  const { data, error } = await supabase!
    .from("reviews")
    .insert({
      product_id: parsed.data.product_id,
      store_id: order.store_id,
      order_id: order.id,
      customer_id: guard.ctx.userId,
      rating: parsed.data.rating,
      comment: parsed.data.comment,
    })
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ review: data }, { status: 201 });
}
