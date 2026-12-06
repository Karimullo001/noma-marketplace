import React from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { SavatClient } from "@/components/xaridor/savat-client";
import type { BuyerCartItem } from "@/components/xaridor/savat-client";

export const dynamic = "force-dynamic";

const CHECKOUT_NOTICES = {
  unavailable: "Savatdagi mahsulotlardan biri yoki uning miqdori o‘zgargan. Savatni tekshirib, qayta urinib ko‘ring.",
  profile: "Profil ma’lumotlarini yuklab bo‘lmadi. Profilni tekshirib, qayta urinib ko‘ring.",
  retry: "Savatni tekshirib bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.",
} as const;

export default async function SavatPage({ searchParams }: { searchParams: { checkout?: string } }) {
  const state = searchParams.checkout;
  const notice = state === "unavailable" || state === "profile" || state === "retry"
    ? CHECKOUT_NOTICES[state] : null;
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8 text-center text-xs text-slate-500">
        Tizim bazasi ulanmagan.
      </div>
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let items: BuyerCartItem[] = [];
  if (user) {
    const { data: cart } = await supabase
      .from("carts")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (cart) {
      const { data } = await supabase
        .from("cart_items")
        .select("id, cart_id, product_id, variant_id, quantity, product:products(*, store:stores(id, name, slug, description, logo_url, address, city, category, phone, social_links, status, verification_status, rating, review_count, avg_rating, fulfillment_rate, completed_orders_count, storefront_photo_url, working_hours, delivery_mode, max_delivery_km, delivery_fee_zones, free_delivery_over_uzs)), variant:product_variants(*)")
        .eq("cart_id", cart.id)
        .order("created_at", { ascending: true });
      const rows = (data as unknown as BuyerCartItem[]) || [];
      items = rows.map((item) => {
        const rawProduct = item.product as unknown;
        const product = (Array.isArray(rawProduct) ? rawProduct[0] : rawProduct) as
          | BuyerCartItem["product"]
          | undefined;
        const rawStore = product?.store as unknown;
        const store = Array.isArray(rawStore) ? rawStore[0] : rawStore;
        const rawVariant = item.variant as unknown;
        const variant = (Array.isArray(rawVariant) ? rawVariant[0] : rawVariant) as
          | BuyerCartItem["variant"]
          | undefined;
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

        return {
          ...item,
          product: isPubliclyAvailable && product ? product : null,
          variant:
            isPubliclyAvailable && variant && variant.active !== false
              ? variant
              : null,
        };
      });
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-4 pb-10 space-y-5">
      <div className="flex items-center justify-between">
        <Link
          href="/xaridor"
          aria-label="Orqaga"
          className="w-9 h-9 rounded-full flex items-center justify-center text-[#0F172A] hover:bg-white transition"
        >
          <ChevronLeft className="w-5 h-5" />
        </Link>
        <h1 className="text-lg font-black text-[#0F172A]">Savatim</h1>
        <div className="w-9" />
      </div>

      {notice && (
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {notice} {state === "profile" && <Link href="/xaridor/profil" className="underline">Profil</Link>}
        </p>
      )}

      {!user ? (
        <div className="bg-white rounded-3xl border border-slate-200/70 p-8 text-center space-y-4 shadow-sm">
          <p className="text-sm font-bold text-[#0F172A]">Savatni ko&apos;rish uchun tizimga kiring</p>
          <Link
            href="/xaridor/kirish?next=/xaridor/savat"
            className="inline-flex items-center justify-center px-6 py-3 rounded-2xl bg-[#0F172A] text-white text-xs font-bold"
          >
            Kirish
          </Link>
        </div>
      ) : (
        <SavatClient initialItems={items} />
      )}
    </div>
  );
}
