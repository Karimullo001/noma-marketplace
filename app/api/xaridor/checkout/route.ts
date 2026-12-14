import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { checkoutSchema } from "@/lib/validation/schemas";
import { notifyOrderCreated } from "@/lib/telegram/events";

export async function POST(request: Request) {
  const guard = await requireRole(["customer", "seller", "admin"]);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Manzil va telefon ma'lumotlarini tekshiring" },
      { status: 400 }
    );
  }

  const adminClient = createAdminSupabaseClient();
  if (!adminClient) return NextResponse.json({ error: "Server bazasi sozlanmagan" }, { status: 503 });

  const idempotencyKey = request.headers.get("x-idempotency-key")?.trim();
  if (idempotencyKey && idempotencyKey.length > 128) {
    return NextResponse.json({ error: "Buyurtma so'rovi kaliti noto'g'ri" }, { status: 400 });
  }

  const { data: checkout, error } = await adminClient.rpc("checkout_marketplace_order", {
    p_customer_id: guard.ctx.userId,
    p_customer_name: parsed.data.customer_name,
    p_customer_phone: parsed.data.customer_phone,
    p_delivery_city: parsed.data.delivery_city,
    p_delivery_address: parsed.data.delivery_address,
    p_delivery_notes: parsed.data.delivery_notes?.trim() || null,
    p_payment_method: parsed.data.payment_method,
    p_fulfillment_type: parsed.data.fulfillment_type,
    p_latitude: parsed.data.latitude ?? null,
    p_longitude: parsed.data.longitude ?? null,
    p_idempotency_key: idempotencyKey || null,
  });

  if (error || !checkout) {
    console.error("[Checkout] Transaction failed:", error);
    return NextResponse.json({ error: "Buyurtma rasmiylashtirishda xatolik" }, { status: 503 });
  }

  if (checkout.conflict) {
    return NextResponse.json({ error: "Bu buyurtma kaliti boshqa so'rovda ishlatilgan" }, { status: 409 });
  }

  const result = checkout.result;
  if (!result?.success) {
    return NextResponse.json(
      { error: result?.message || "Buyurtma rasmiylashtirishda xatolik" },
      { status: 400 }
    );
  }
  if (checkout.legacy) return NextResponse.json(result, { status: 200 });

  // Replay can recover an interrupted enqueue. The outbox deduplicates each order notification.
  if (Array.isArray(result.orders)) {
    for (const ord of result.orders) {
      const orderId = typeof ord.id === "string" ? ord.id : typeof ord.order_id === "string" ? ord.order_id : null;
      if (orderId) {
        try {
          await notifyOrderCreated(orderId);
        } catch (err) {
          console.error("[Checkout] Failed to dispatch telegram notification:", err);
        }
      }
    }
  }

  return NextResponse.json(result, { status: checkout.replayed ? 200 : 201 });
}
