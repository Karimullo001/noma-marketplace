import React from "react";
import Link from "next/link";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { OrdersClient } from "@/components/xaridor/orders-client";
import { RealtimeRefresh } from "@/components/shared/realtime-listener";
import { canReadOrderCard, readCustomerOrderCards } from "@/lib/payments/store-card-access";
import type { Order } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function XaridorOrdersPage() {
  const supabase = await createServerSupabaseClient();
  const user = (await supabase?.auth.getUser())?.data.user;
  if (!user || !supabase) {
    return (
      <section className="mx-auto max-w-5xl space-y-4 px-4 py-8">
        <h1 className="text-2xl font-black text-primary">Mening buyurtmalarim</h1>
        <p className="text-sm text-muted-foreground">Buyurtma holatini ko‘rish uchun hisobingizga kiring.</p>
        <Link className="inline-block rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white"
          href="/xaridor/kirish?next=/xaridor/buyurtmalar">Kirish</Link>
      </section>
    );
  }

  const [{ data: rawOrders }, { data: reviews }] = await Promise.all([
    supabase
      .from("orders")
      .select("*, transfer_claim:order_transfer_claims!orders_transfer_claim_id_fkey(id,reference,state), store:stores(id, name, slug, logo_url, phone, address), items:order_items(*), delivery:deliveries(*)")
      .eq("customer_id", user.id)
      .order("created_at", { ascending: false }),
    supabase.from("reviews").select("order_id, product_id").eq("customer_id", user.id),
  ]);

  const ownOrders = (rawOrders || []) as unknown as Order[];
  const eligibleOrderIds = ownOrders.filter((order) => canReadOrderCard(order, user.id)).map((order) => order.id);
  const pickupIds = ownOrders.filter(order => order.customer_id === user.id &&
    order.fulfillment_type === "pickup" && order.status === "ready" &&
    (order.payment_status === "paid" || !order.pickup_expires_at || Date.parse(order.pickup_expires_at) > Date.now())).map(order => order.id);
  const [cards, codes] = await Promise.all([
    readCustomerOrderCards(user.id, eligibleOrderIds),
    pickupIds.length ? createAdminSupabaseClient()?.from("order_pickup_codes")
      .select("order_id,code").in("order_id", pickupIds) : null,
  ]);
  const pickupCodes = new Map<string,string>(codes?.data?.map(row => [row.order_id, row.code]));
  const orders = ownOrders.map((order) => {
    const store = Array.isArray(order.store) ? order.store[0] : order.store;
    const pickup_code = pickupCodes.get(order.id);
    if (!store) return { ...order, pickup_code, store: undefined };
    const card = cards.get(order.id);
    return {
      ...order,
      pickup_code,
      store: {
        ...store,
        click_url: card?.clickUrl, payme_url: card?.paymeUrl,
        payment_card_number: card?.cardNumber || null,
        payment_card_holder_name: card?.cardHolderName || null,
      },
    };
  });

  const reviewedPairs = (reviews || []).map((r) => `${r.order_id}:${r.product_id}`);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <RealtimeRefresh
        channelName={`customer-orders-${user.id}`}
        subscriptions={[{ table: "orders", filter: `customer_id=eq.${user.id}` }]}
      />
      <div>
        <h1 className="text-2xl font-black text-primary">Mening buyurtmalarim</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Buyurtmalar holati sotuvchi yangilaganda avtomatik yangilanadi
        </p>
      </div>
      <OrdersClient orders={orders} reviewedPairs={reviewedPairs} />
    </div>
  );
}
