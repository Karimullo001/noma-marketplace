import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CheckoutClient } from "@/components/xaridor/checkout-client";
import type { Address, CartItem, Profile } from "@/types/database";
import { everyCheckoutStoreAcceptsCard } from "@/lib/payments/store-card-access";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { getPurchasableCartLine } from "@/lib/commerce/cart-readiness";

export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  const supabase = await createServerSupabaseClient();
  if (!supabase) redirect("/xaridor/kirish");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/xaridor/kirish?next=/xaridor/buyurtma");

  const [{ data: profile }, { data: cart }, { data: addresses }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("carts").select("id").eq("user_id", user.id).maybeSingle(),
    supabase.from("addresses").select("*").eq("user_id", user.id).order("is_default", { ascending: false }),
  ]);

  if (!profile) redirect("/xaridor/savat?checkout=profile");

  const items: CartItem[] = [];
  let cardPaymentAvailable = false;
  if (cart) {
    const { data, error: itemsError } = await supabase
      .from("cart_items")
      .select("id, cart_id, product_id, variant_id, quantity, product:products(*, store:stores(id, name, slug, delivery_mode, status, verification_status)), variant:product_variants(*)")
      .eq("cart_id", cart.id);

    type CheckoutStore = {
      id: string;
      name: string;
      slug: string;
      delivery_mode?: string;
      status?: string;
      verification_status?: string;
    };
    type ProductWithCard = Omit<CartItem["product"], "store"> & {
      store: CheckoutStore | CheckoutStore[] | null;
    };
    type RawCartItem = Omit<CartItem, "product" | "variant"> & {
      product: ProductWithCard | ProductWithCard[] | null;
      variant: CartItem["variant"] | CartItem["variant"][] | null;
    };

    if (itemsError) redirect("/xaridor/savat?checkout=retry");
    const rawItems = (data || []) as unknown as RawCartItem[];
    const storeIds = new Set<string>();

    for (const row of rawItems) {
      const ready = getPurchasableCartLine<CheckoutStore, ProductWithCard, CartItem["variant"]>(row);
      if (!ready) redirect("/xaridor/savat?checkout=unavailable");
      const { product, variant, store } = ready;
      storeIds.add(store.id);
      const safeStore = { id: store.id, name: store.name, slug: store.slug, delivery_mode: store.delivery_mode };
      items.push({
        ...row,
        product: { ...product, store: safeStore },
        variant,
      } as CartItem);
    }

    cardPaymentAvailable = await everyCheckoutStoreAcceptsCard(Array.from(storeIds));
  }

  if (items.length === 0) redirect("/xaridor/savat");

  const { data: aiUsage } = (await createAdminSupabaseClient()?.rpc("get_ai_stylist_usage", { p_user_id: user.id })) ?? {};


  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-10 space-y-5">
      <div className="flex items-center justify-between">
        <Link
          href="/xaridor/savat"
          aria-label="Orqaga"
          className="w-9 h-9 rounded-full flex items-center justify-center text-[#0F172A] hover:bg-white transition"
        >
          <ChevronLeft className="w-5 h-5" />
        </Link>
        <h1 className="text-lg font-black text-[#0F172A]">Rasmiylashtirish</h1>
        <div className="w-9" />
      </div>

      <CheckoutClient
        profile={profile as Profile}
        items={items}
        addresses={(addresses as Address[]) || []}
        cardPaymentAvailable={cardPaymentAvailable}
        specialistDiscountAvailable={aiUsage?.specialistDiscountAvailable === true}
      />
    </div>
  );
}
