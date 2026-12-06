import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CheckoutClient } from "@/components/xaridor/checkout-client";
import type { Address, CartItem, Profile } from "@/types/database";
import { omitObjectKeys } from "@/lib/payments/store-card";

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

  let items: CartItem[] = [];
  let cardPaymentAvailable = false;
  if (cart) {
    const { data } = await supabase
      .from("cart_items")
      .select("id, cart_id, product_id, variant_id, quantity, product:products(*, store:stores(id, name, slug, status, verification_status, card_encrypted, card_key_version)), variant:product_variants(*)")
      .eq("cart_id", cart.id);

    type StoreWithCard = {
      id: string;
      name: string;
      slug: string;
      status?: string;
      verification_status?: string;
      card_encrypted?: string | null;
      card_key_version?: string | null;
    };
    type ProductWithCard = Omit<CartItem["product"], "store"> & {
      store: StoreWithCard | StoreWithCard[] | null;
    };
    type RawCartItem = Omit<CartItem, "product" | "variant"> & {
      product: ProductWithCard | ProductWithCard[] | null;
      variant: CartItem["variant"] | CartItem["variant"][] | null;
    };

    const rawItems = (data || []) as unknown as RawCartItem[];
    const storeById = new Map<string, StoreWithCard>();
    for (const row of rawItems) {
      const product = Array.isArray(row.product) ? row.product[0] : row.product;
      const storeValue = product?.store;
      const store = Array.isArray(storeValue) ? storeValue[0] : storeValue;
      if (store) storeById.set(store.id, store);
    }

    cardPaymentAvailable =
      storeById.size > 0 &&
      Array.from(storeById.values()).every((store) =>
        Boolean(store.card_encrypted && store.card_key_version) &&
        store.status === "active" &&
        store.verification_status === "approved"
      );

    items = rawItems.map((row) => {
      const productValue = Array.isArray(row.product) ? row.product[0] : row.product;
      const storeValue = productValue?.store;
      const store = Array.isArray(storeValue) ? storeValue[0] : storeValue;
      const variantValue = Array.isArray(row.variant) ? row.variant[0] : row.variant;

      if (!productValue) return { ...row, product: null, variant: variantValue } as unknown as CartItem;
      const safeStore = store
        ? omitObjectKeys(store, ["card_encrypted", "card_key_version", "status", "verification_status"] as const)
        : null;

      return {
        ...row,
        product: { ...productValue, store: store ? safeStore : null },
        variant: variantValue,
      } as unknown as CartItem;
    });
  }

  if (items.length === 0) redirect("/xaridor/savat");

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
      />
    </div>
  );
}
