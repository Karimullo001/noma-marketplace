import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { checkoutSchema } from "@/lib/validation/schemas";
import { notifyOrderCreated } from "@/lib/telegram/events";

const idempotencyKeySchema = z.string().trim().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/);

export async function POST(request: Request) {
  const guard = await requireRole(["customer", "seller", "admin"]);
  if (!guard.ok) return guard.response;

  const rawKey = request.headers.get("x-idempotency-key");
  const idempotencyKey = idempotencyKeySchema.safeParse(rawKey);
  if (!idempotencyKey.success) {
    return NextResponse.json(
      { error: "Checkout xavfsizligi uchun X-Idempotency-Key sarlavhasi talab qilinadi. Sahifani yangilang va qayta urinib ko'ring." },
      { status: 400 }
    );
  }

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

  const { data: result, error } = await adminClient.rpc("checkout_cart_idempotent", {
    p_idempotency_key: idempotencyKey.data,
    p_customer_id: guard.ctx.userId,
    p_customer_name: parsed.data.customer_name,
    p_customer_phone: parsed.data.customer_phone,
    p_delivery_city: parsed.data.delivery_city,
    p_delivery_address: parsed.data.delivery_address,
    p_delivery_notes: parsed.data.delivery_notes?.trim() || null,
    p_payment_method: parsed.data.payment_method,
  });

  if (error) {
    console.error("[Checkout] Atomic checkout RPC failed:", error.message);
    return NextResponse.json({ error: "Buyurtmani xavfsiz rasmiylashtirib bo'lmadi. Qayta urinib ko'ring." }, { status: 503 });
  }
  if (!result?.success) {
    const status = result?.code === "idempotency_key_reused" ? 409 : 400;
    return NextResponse.json(
      { error: result?.message || "Buyurtma rasmiylashtirishda xatolik", code: result?.code },
      { status }
    );
  }

  // Notification must not be duplicated when the same checkout is replayed.
  if (!result.idempotent_replay && Array.isArray(result.orders)) {
    for (const order of result.orders) {
      const orderId = order.order_id || order.id;
      if (orderId) {
        notifyOrderCreated(orderId).catch((err) => {
          console.error("[Checkout] Telegram notification dispatch failed:", err);
        });
      }
    }
  }

  return NextResponse.json(result, { status: result.idempotent_replay ? 200 : 201 });
}
