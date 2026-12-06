import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { decryptStorePaymentCard } from "@/lib/payments/store-card";

const CARD_FIELDS = "id, card_encrypted, card_key_version";

// This function is server-only. The ownership condition remains in the privileged query.
export async function readSellerStoreCard(sellerId: string, storeId: string) {
  const admin = createAdminSupabaseClient();
  if (!admin) return null;
  const { data, error } = await admin.from("stores")
    .select(CARD_FIELDS)
    .eq("seller_id", sellerId)
    .eq("id", storeId)
    .maybeSingle();

  if (error || !data) return null;
  return safeDecode(data);
}

function safeDecode(row: { card_encrypted?: string | null; card_key_version?: string | null }) {
  try {
    return decryptStorePaymentCard(row.card_encrypted, row.card_key_version);
  } catch {
    console.error("[Store payout] Unable to decode configured details");
    return null;
  }
}

// Store IDs must come from cart lines already checked in the signed-in user's session.
export async function everyCheckoutStoreAcceptsCard(ownedCartStoreIds: string[]) {
  const ids = Array.from(new Set(ownedCartStoreIds));
  const admin = createAdminSupabaseClient();
  if (!admin || !ids.length) return false;

  const { data, error } = await admin
    .from("stores")
    .select(CARD_FIELDS)
    .eq("status", "active")
    .eq("verification_status", "approved")
    .in("id", ids);

  return !error && data?.length === ids.length &&
    data.every((store) => Boolean(store.card_encrypted && store.card_key_version));
}

interface CardOrderAccess {
  id: string;
  customer_id: string;
  store_id: string;
  status: string;
  payment_method: string | null;
  payment_status: string | null;
}

export function canReadOrderCard(order: CardOrderAccess, customerId: string) {
  return order.customer_id === customerId &&
    order.payment_method === "card_on_delivery" &&
    order.payment_status === "unpaid" &&
    ["accepted", "preparing", "ready", "shipped", "delivered"].includes(order.status);
}

export async function readCustomerOrderCards(customerId: string, ownOrderIds: string[]) {
  const admin = createAdminSupabaseClient();
  const cards = new Map<string, NonNullable<ReturnType<typeof safeDecode>>>();
  const orderIds = Array.from(new Set(ownOrderIds));
  if (!admin || !orderIds.length) return cards;

  // Query order ownership again at the privileged boundary. No card data is
  // requested until the order has passed both ownership and eligibility checks.
  const { data: rows, error } = await admin
    .from("orders")
    .select("id, customer_id, store_id, status, payment_method, payment_status")
    .eq("customer_id", customerId)
    .in("id", orderIds);

  if (error || !rows?.length) return cards;
  const eligible = rows.filter((row) => canReadOrderCard(row, customerId));
  const ids = Array.from(new Set(eligible.map((row) => row.store_id)));
  if (!ids.length) return cards;
  const { data: stores, error: storeError } = await admin.from("stores").select(CARD_FIELDS).in("id", ids);
  if (storeError || !stores) return cards;
  const byStore = new Map(stores.map((row) => [row.id, safeDecode(row)]));
  for (const order of eligible) {
    const card = byStore.get(order.store_id);
    if (card) cards.set(order.id, card);
  }
  return cards;
}
