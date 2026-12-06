import React from "react";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { OrdersClient } from "@/components/xaridor/orders-client";
import { RealtimeRefresh } from "@/components/shared/realtime-listener";
import { decryptStorePaymentCard } from "@/lib/payments/store-card";
import type { Order } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function XaridorOrdersPage() {
  const supabase = await createServerSupabaseClient();
  if (!supabase) redirect("/xaridor/kirish");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/xaridor/kirish?next=/xaridor/buyurtmalar");

  const [{ data: rawOrders }, { data: reviews }] = await Promise.all([
    supabase
      .from("orders")
      .select("*, store:stores(id, name, slug, logo_url, phone, card_encrypted, card_key_version), items:order_items(*), delivery:deliveries(*)")
      .eq("customer_id", user.id)
      .order("created_at", { ascending: false }),
    supabase.from("reviews").select("order_id, product_id").eq("customer_id", user.id),
  ]);

  const orders = (rawOrders || []).map((order) => {
    const rawStore = order.store as (Record<string, unknown> & {
      card_encrypted?: string | null;
      card_key_version?: string | null;
    }) | Array<Record<string, unknown> & {
      card_encrypted?: string | null;
      card_key_version?: string | null;
    }> | null;
    const store = Array.isArray(rawStore) ? rawStore[0] : rawStore;
    let card = null;
    const eligibleStatus = !["pending", "rejected", "cancelled"].includes(order.status);

    if (
      store &&
      order.payment_method === "card_on_delivery" &&
      order.payment_status !== "paid" &&
      eligibleStatus
    ) {
      try {
        card = decryptStorePaymentCard(store.card_encrypted, store.card_key_version);
      } catch (error) {
        console.error("[Customer Orders] Store card decryption failed:", error);
      }
    }

    if (!store) return order as unknown as Order;
    const {
      card_encrypted: _ciphertext,
      card_key_version: _keyVersion,
      ...safeStore
    } = store;

    return {
      ...order,
      store: {
        ...safeStore,
        payment_card_number: card?.cardNumber || null,
        payment_card_holder_name: card?.cardHolderName || null,
      },
    } as unknown as Order;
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
