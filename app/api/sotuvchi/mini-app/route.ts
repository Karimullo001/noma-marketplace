import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { readSellerStoreCard } from "@/lib/payments/store-card-access";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireRole(["seller"]);
  if (!guard.ok) return guard.response;

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase ulanmagan" }, { status: 503 });
  }

  const store = guard.ctx.store;

  const { data: categories } = await supabase
    .from("categories")
    .select("id, name, slug, parent_id")
    .eq("is_active", true)
    .order("display_order");

  if (!store) {
    return NextResponse.json({
      store: null,
      categories: categories || [],
      products: [],
      orders: [],
      stats: { totalOrders: 0, pendingOrders: 0, totalRevenue: 0, activeProducts: 0, lowStockCount: 0 },
    });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Statistika xizmati ulanmagan" }, { status: 503 });

  const [prodRes, orderRes, analyticsRes] = await Promise.all([
    supabase
      .from("products")
      .select("id, name, base_price, discount_price, images, is_active, is_archived, created_at, variants:product_variants(id, size, color, stock_quantity)")
      .eq("store_id", store.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("orders")
      .select("id, order_number, status, total_amount, payment_method, payment_status, transfer_claim:order_transfer_claims!orders_transfer_claim_id_fkey(id,reference,state), fulfillment_type, requires_pickup_code, pickup_expires_at, delivery_fee, customer_name, customer_phone, delivery_city, delivery_address, delivery_notes, created_at, items:order_items(id, product_name, size, color, quantity, unit_price, total_price)")
      .eq("store_id", store.id)
      .order("created_at", { ascending: false })
      .limit(30),
    admin.rpc("marketplace_order_analytics", { p_store_id: store.id }),
  ]);

  if (prodRes.error || orderRes.error || analyticsRes.error || !analyticsRes.data) {
    console.error("[Seller Mini App] Data query failed:", {
      products: prodRes.error?.code || null,
      orders: orderRes.error?.code || null,
      analytics: analyticsRes.error?.code || null,
    });
    return NextResponse.json(
      { error: "Sotuvchi ma'lumotlarini yuklab bo'lmadi. Sahifani yangilang." },
      { status: 500 }
    );
  }

  const products = prodRes.data || [];
  const orders = orderRes.data || [];
  const storeCard = await readSellerStoreCard(guard.ctx.userId, store.id);

  let lowStockCount = 0;
  for (const p of products) {
    const vars = (p.variants as { stock_quantity: number }[]) || [];
    if (vars.some((v) => v.stock_quantity <= 2)) lowStockCount++;
  }

  const { totalOrders, pendingOrders, totalRevenue, dailySeries } = analyticsRes.data;

  return NextResponse.json({
    store: {
      ...store,
      click_url: storeCard?.clickUrl || "",
      payme_url: storeCard?.paymeUrl || "",
      payment_card_number: storeCard?.cardNumber || "",
      payment_card_holder_name: storeCard?.cardHolderName || "",
    },
    categories: categories || [],
    products,
    orders,
    dailySeries,
    stats: {
      totalOrders,
      pendingOrders,
      totalRevenue,
      activeProducts: products.filter((p) => p.is_active && !p.is_archived).length,
      lowStockCount,
    },
  });
}
