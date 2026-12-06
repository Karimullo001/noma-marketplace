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

  if (parsed.data.payment_method === "card_on_delivery") {
    const { data: cart, error: cartError } = await adminClient
      .from("carts")
      .select("id")
      .eq("user_id", guard.ctx.userId)
      .maybeSingle();

    if (cartError || !cart?.id) {
      return NextResponse.json({ error: "Savatni tekshirib bo'lmadi." }, { status: 400 });
    }

    const { data: cartItems, error: itemsError } = await adminClient
      .from("cart_items")
      .select("product_id")
      .eq("cart_id", cart.id);

    if (itemsError || !cartItems?.length) {
      return NextResponse.json({ error: "Savatdagi mahsulotlar tekshirilmadi." }, { status: 400 });
    }

    const productIds = Array.from(new Set(cartItems.map((item) => item.product_id)));
    const { data: products, error: productsError } = await adminClient
      .from("products")
      .select("store_id")
      .in("id", productIds);

    if (productsError || !products?.length) {
      return NextResponse.json({ error: "Do'konlar ma'lumotini tekshirib bo'lmadi." }, { status: 400 });
    }

    const storeIds = Array.from(new Set(products.map((product) => product.store_id)));
    const { data: stores, error: storesError } = await adminClient
      .from("stores")
      .select("id, status, verification_status, card_encrypted, card_key_version")
      .in("id", storeIds);

    const hasEveryCard = !storesError &&
      stores?.length === storeIds.length &&
      stores.every((store) =>
        store.status === "active" &&
        store.verification_status === "approved" &&
        Boolean(store.card_encrypted && store.card_key_version)
      );

    if (!hasEveryCard) {
      return NextResponse.json({
        error: "Savatdagi barcha do'konlar karta o'tkazmasini qabul qila olmaydi. Naqd pul usulini tanlang.",
      }, { status: 400 });
    }
  }

  // Payment method is stored in orders.payment_method; keep delivery_notes for the customer's actual note only;
  const combinedNotes = parsed.data.delivery_notes?.trim() || null;

  const { data: result, error } = await adminClient.rpc("checkout_cart", {
    p_customer_id: guard.ctx.userId,
    p_customer_name: parsed.data.customer_name,
    p_customer_phone: parsed.data.customer_phone,
    p_delivery_city: parsed.data.delivery_city,
    p_delivery_address: parsed.data.delivery_address,
    p_delivery_notes: combinedNotes || null,
    p_payment_method: parsed.data.payment_method,
    p_fulfillment_type: parsed.data.fulfillment_type,
    p_latitude: parsed.data.latitude ?? null,
    p_longitude: parsed.data.longitude ?? null,
  });

  if (error || !result?.success) {
    return NextResponse.json(
      { error: result?.message || error?.message || "Buyurtma rasmiylashtirishda xatolik" },
      { status: 400 }
    );
  }

  // Save the delivery pin as the customer's default address after the atomic
  // order transaction succeeds. Order and delivery coordinates are already
  // committed by checkout_cart itself.
  if (
    parsed.data.fulfillment_type === "delivery" &&
    parsed.data.latitude != null &&
    parsed.data.longitude != null
  ) {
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

    await adminClient
      .from("addresses")
      .update({ is_default: false, updated_at: new Date().toISOString() })
      .eq("user_id", guard.ctx.userId)
      .eq("is_default", true);

    if (existingAddress?.id) {
      await adminClient.from("addresses").update(savedAddress).eq("id", existingAddress.id);
    } else {
      await adminClient.from("addresses").insert(savedAddress);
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
