import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { cartAddSchema, cartUpdateSchema } from "@/lib/validation/schemas";

export async function GET() {
  const guard = await requireRole(["customer", "seller", "admin"]);
  if (!guard.ok) return guard.response;

  const supabase = await createServerSupabaseClient();
  const { data: cart } = await supabase!
    .from("carts")
    .select("id")
    .eq("user_id", guard.ctx.userId)
    .maybeSingle();

  if (!cart) return NextResponse.json({ items: [] });

  const { data: items, error } = await supabase!
    .from("cart_items")
    .select(`
      id, cart_id, product_id, variant_id, quantity,
      product:products(*, store:stores(id, name, slug, description, logo_url, address, city, category, phone, social_links, status, verification_status, rating, review_count, avg_rating, fulfillment_rate, completed_orders_count, storefront_photo_url, working_hours, delivery_mode, max_delivery_km, delivery_fee_zones, free_delivery_over_uzs)),
      variant:product_variants(*)
    `)
    .eq("cart_id", cart.id)
    .order("created_at", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  // RLS can intentionally hide unapproved seller-owned products from another account.
  // Keep the buyer's cart row visible so it can be removed, but never serialize hidden listing data.
  const safeItems = (items ?? []).map((item) => {
    const rawProduct = item.product as unknown;
    const productValue = Array.isArray(rawProduct) ? rawProduct[0] : rawProduct;
    const product = productValue as
      | {
          is_active: boolean;
          is_archived: boolean;
          moderation_status: string;
          hidden_due_to_reports: boolean;
          store:
            | { status: string; verification_status: string }
            | Array<{ status: string; verification_status: string }>
            | null;
        }
      | null
      | undefined;
    const rawStore = product?.store as unknown;
    const store = Array.isArray(rawStore) ? rawStore[0] : rawStore;
    const isPubliclyAvailable = Boolean(
      product &&
        product.is_active &&
        !product.is_archived &&
        product.moderation_status === "approved" &&
        !product.hidden_due_to_reports &&
        store &&
        (store as { status: string }).status === "active" &&
        (store as { verification_status: string }).verification_status === "approved"
    );

    const rawVariant = item.variant as unknown;
    const variant = Array.isArray(rawVariant) ? rawVariant[0] : rawVariant;

    return isPubliclyAvailable
      ? { ...item, product, variant }
      : { ...item, product: null, variant: null };
  });

  return NextResponse.json({ items: safeItems });
}

export async function POST(request: Request) {
  const guard = await requireRole(["customer", "seller", "admin"]);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const parsed = cartAddSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Mahsulot ma'lumotlari noto'g'ri" }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();

  // Verify variant is active & has enough stock
  const { data: variant } = await supabase!
    .from("product_variants")
    .select("id, stock_quantity, active, product:products!inner(id, is_active, is_archived, moderation_status, hidden_due_to_reports, store:stores!inner(status, verification_status))")
    .eq("id", parsed.data.variant_id)
    .eq("product_id", parsed.data.product_id)
    .maybeSingle();

  if (!variant) {
    return NextResponse.json({ error: "Tanlangan variant topilmadi" }, { status: 404 });
  }

  const rawLinkedProduct = variant.product as unknown;
  const linkedProductValue = Array.isArray(rawLinkedProduct)
    ? rawLinkedProduct[0]
    : rawLinkedProduct;
  const linkedProduct = linkedProductValue as
    | {
        is_active: boolean;
        is_archived: boolean;
        moderation_status: string;
        hidden_due_to_reports: boolean;
        store:
          | { status: string; verification_status: string }
          | Array<{ status: string; verification_status: string }>
          | null;
      }
    | null
    | undefined;
  const rawLinkedStore = linkedProduct?.store as unknown;
  const linkedStore = Array.isArray(rawLinkedStore) ? rawLinkedStore[0] : rawLinkedStore;

  if (
    !variant.active ||
    !linkedProduct ||
    !linkedProduct.is_active ||
    linkedProduct.is_archived ||
    linkedProduct.moderation_status !== "approved" ||
    linkedProduct.hidden_due_to_reports ||
    !linkedStore ||
    (linkedStore as { status: string }).status !== "active" ||
    (linkedStore as { verification_status: string }).verification_status !== "approved"
  ) {
    return NextResponse.json(
      { error: "Bu mahsulot hozir xarid uchun mavjud emas." },
      { status: 404 }
    );
  }

  if (variant.stock_quantity < parsed.data.quantity) {
    return NextResponse.json(
      { error: `Omborda yetarli mahsulot yo'q. Mavjud: ${variant.stock_quantity} dona.` },
      { status: 400 }
    );
  }

  let { data: cart } = await supabase!
    .from("carts")
    .select("id")
    .eq("user_id", guard.ctx.userId)
    .maybeSingle();

  if (!cart) {
    const { data: createdCart, error: cartErr } = await supabase!
      .from("carts")
      .insert({ user_id: guard.ctx.userId })
      .select("id")
      .single();
    if (cartErr || !createdCart) {
      return NextResponse.json({ error: "Savat yaratib bo'lmadi" }, { status: 500 });
    }
    cart = createdCart;
  }

  const { data: existingItem } = await supabase!
    .from("cart_items")
    .select("id, quantity")
    .eq("cart_id", cart.id)
    .eq("variant_id", parsed.data.variant_id)
    .maybeSingle();

  const nextQty = (existingItem?.quantity || 0) + parsed.data.quantity;
  if (nextQty > variant.stock_quantity) {
    return NextResponse.json(
      { error: `Ombordagi mavjud miqdordan (${variant.stock_quantity} dona) ortiq qo'shib bo'lmaydi.` },
      { status: 400 }
    );
  }

  const writeResult = existingItem
    ? await supabase!
        .from("cart_items")
        .update({ quantity: nextQty })
        .eq("id", existingItem.id)
    : await supabase!.from("cart_items").insert({
        cart_id: cart.id,
        product_id: parsed.data.product_id,
        variant_id: parsed.data.variant_id,
        quantity: nextQty,
      });

  if (writeResult.error) {
    console.error("[Buyer Cart] Failed to save item:", writeResult.error);
    return NextResponse.json({ error: "Mahsulot savatga qo'shilmadi." }, { status: 500 });
  }

  return NextResponse.json({ success: true, message: "Mahsulot savatga qo'shildi" });
}

export async function PATCH(request: Request) {
  const guard = await requireRole(["customer", "seller", "admin"]);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }

  const parsed = cartUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Miqdor noto'g'ri" }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  if (parsed.data.quantity === 0) {
    const { error } = await supabase!
      .from("cart_items")
      .delete()
      .eq("id", parsed.data.item_id);
    if (error) {
      return NextResponse.json({ error: "Mahsulotni savatdan olib tashlab bo'lmadi." }, { status: 400 });
    }
    return NextResponse.json({ success: true });
  }

  const { data: item } = await supabase!
    .from("cart_items")
    .select("id, variant:product_variants(stock_quantity)")
    .eq("id", parsed.data.item_id)
    .maybeSingle();

  const stock = (item?.variant as unknown as { stock_quantity: number } | null)?.stock_quantity ?? 0;
  if (!item) {
    return NextResponse.json({ error: "Savatdagi mahsulot topilmadi." }, { status: 404 });
  }
  if (stock <= 0 || parsed.data.quantity > stock) {
    return NextResponse.json(
      { error: stock <= 0 ? "Bu variant hozir xarid uchun mavjud emas." : `Omborda faqat ${stock} dona mavjud.` },
      { status: 400 }
    );
  }

  const { error } = await supabase!
    .from("cart_items")
    .update({ quantity: parsed.data.quantity })
    .eq("id", parsed.data.item_id);

  if (error) {
    return NextResponse.json({ error: "Savatdagi miqdorni yangilab bo'lmadi." }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}
