import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CheckoutClient } from "@/components/xaridor/checkout-client";
import type { Address, CartItem, Profile } from "@/types/database";
import { isPublicProductVisible } from "@/lib/marketplace/visibility";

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
  if (cart) {
    const { data } = await supabase
      .from("cart_items")
      .select("id, cart_id, product_id, variant_id, quantity, product:products(*, store:stores(*)), variant:product_variants(*)")
      .eq("cart_id", cart.id);
    const rows = (data as unknown as Array<Record<string, unknown>>) || [];
    items = rows.flatMap((row) => {
      const rawProduct = row.product;
      const productValue = Array.isArray(rawProduct) ? rawProduct[0] : rawProduct;
      if (!productValue || typeof productValue !== "object") return [];

      const productRecord = productValue as Record<string, unknown>;
      const rawStore = productRecord.store;
      const store = Array.isArray(rawStore) ? rawStore[0] : rawStore;
      const rawVariant = row.variant;
      const variantValue = Array.isArray(rawVariant) ? rawVariant[0] : rawVariant;
      if (!variantValue || typeof variantValue !== "object") return [];

      const product = { ...productRecord, store };
      const variant = variantValue as Record<string, unknown>;
      const quantity = typeof row.quantity === "number" ? row.quantity : 0;
      const available = isPublicProductVisible(
        product as { is_active?: boolean; is_archived?: boolean; hidden_due_to_reports?: boolean },
        store as { status?: string; verification_status?: string } | null
      );

      if (
        !available ||
        variant.active === false ||
        typeof variant.stock_quantity !== "number" ||
        variant.stock_quantity < quantity
      ) {
        return [];
      }

      return [{ ...row, product, variant } as unknown as CartItem];
    });

    if (items.length !== rows.length) {
      redirect("/xaridor/savat?checkout=unavailable");
    }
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
      />
    </div>
  );
}
