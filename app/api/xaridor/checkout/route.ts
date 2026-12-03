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
  if (idempotencyKey) {
    const lockKey = `checkout:${guard.ctx.userId}:${idempotencyKey}`;
    const { data: existingLock } = await adminClient
      .from("app_settings")
      .select("value")
      .eq("key", lockKey)
      .maybeSingle();

    if (existingLock?.value) {
      return NextResponse.json(existingLock.value, { status: 200 });
    }
  }

  const paymentLabel = parsed.data.payment_method === "card_on_delivery"
    ? "To'lov: Karta orqali (yetkazib berishda)"
    : "To'lov: Naqd pul (yetkazib berishda)";
  const combinedNotes = [paymentLabel, parsed.data.delivery_notes?.trim()]
    .filter(Boolean)
    .join(" | ");

  const { data: result, error } = await adminClient.rpc("checkout_cart", {
    p_customer_id: guard.ctx.userId,
    p_customer_name: parsed.data.customer_name,
    p_customer_phone: parsed.data.customer_phone,
    p_delivery_city: parsed.data.delivery_city,
    p_delivery_address: parsed.data.delivery_address,
    p_delivery_notes: combinedNotes || null,
    // The atomic checkout RPC supports cash-on-delivery. Store the selected
    // card-on-delivery method on the created order immediately afterward.
    p_payment_method: "cash_on_delivery",
  });

  if (error || !result?.success) {
    return NextResponse.json(
      { error: result?.message || error?.message || "Buyurtma rasmiylashtirishda xatolik" },
      { status: 400 }
    );
  }

  const createdOrderIds = Array.isArray(result.orders)
    ? result.orders.map((order: { id?: unknown; order_id?: unknown }) =>
        typeof order.id === "string" ? order.id : typeof order.order_id === "string" ? order.order_id : null
      ).filter((id: string | null): id is string => Boolean(id))
    : [];

  if (createdOrderIds.length > 0) {
    const orderUpdate: Record<string, unknown> = {
      payment_method: parsed.data.payment_method,
      fulfillment_type: parsed.data.fulfillment_type,
    };
    await adminClient.from("orders").update(orderUpdate).in("id", createdOrderIds);

    if (parsed.data.fulfillment_type === "delivery" &&
        parsed.data.latitude != null && parsed.data.longitude != null) {
      await adminClient.from("deliveries").update({
        latitude: parsed.data.latitude,
        longitude: parsed.data.longitude,
      }).in("order_id", createdOrderIds);

      const savedAddress = {
        user_id: guard.ctx.userId,
        label: "Yetkazib berish",
        city: parsed.data.delivery_city,
        street_address: parsed.data.delivery_address,
        phone: parsed.data.customer_phone,
        latitude: parsed.data.latitude,
        longitude: parsed.data.longitude,
        is_default: true,
        updated_at: new Date().toISOString(),
      };
      const { data: existingAddress } = await adminClient
        .from("addresses")
        .select("id")
        .eq("user_id", guard.ctx.userId)
        .eq("latitude", parsed.data.latitude)
        .eq("longitude", parsed.data.longitude)
        .maybeSingle();

      if (existingAddress?.id) {
        await adminClient.from("addresses").update(savedAddress).eq("id", existingAddress.id);
      } else {
        await adminClient.from("addresses").insert(savedAddress);
      }
    }

    if (parsed.data.payment_method === "card_on_delivery") {
      await adminClient.from("payment_records")
        .update({ provider: "card_on_delivery" })
        .in("order_id", createdOrderIds);
    }
  }

  if (idempotencyKey) {
    await adminClient.from("app_settings").upsert({
      key: `checkout:${guard.ctx.userId}:${idempotencyKey}`,
      value: result,
      updated_at: new Date().toISOString(),
    });
  }

  // Keep this request alive until the seller/customer Telegram notifications
  // have at least been attempted and persisted to the outbox.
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

  return NextResponse.json(result, { status: 201 });
}
