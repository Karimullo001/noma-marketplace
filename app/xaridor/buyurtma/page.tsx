import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CheckoutClient } from "@/components/xaridor/checkout-client";
import type { Address, CartItem, Profile } from "@/types/database";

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
    items = (data as unknown as CartItem[]) || [];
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
