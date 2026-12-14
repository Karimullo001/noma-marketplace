import React from "react";
import Link from "next/link";
import { PlusCircle } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { SellerProductsClient } from "@/components/sotuvchi/seller-products-client";
import type { Product } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function SellerProductsPage() {
  const supabase = (await createServerSupabaseClient())!;
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: store } = await supabase
    .from("stores")
    .select("id, status, verification_status, rejection_reason")
    .eq("seller_id", user!.id)
    .single();
  if (!store) {
    return (
      <div className="rounded-2xl border border-border bg-white p-8 text-center space-y-2">
        <h1 className="text-lg font-black text-primary">Do&apos;kon topilmadi</h1>
        <p className="text-sm text-muted-foreground">Mahsulot qo&apos;shishdan oldin sotuvchi do&apos;koningizni yarating.</p>
        <Link href="/sotuvchi/dokon-yaratish" className="inline-flex rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white">
          Do&apos;kon yaratish
        </Link>
      </div>
    );
  }

  const { data: products } = await supabase
    .from("products")
    .select("*, category:categories(*), brand:brands(*), variants:product_variants(*)")
    .eq("store_id", store.id)
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-6">
      {store.status !== "active" ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <p className="font-bold">Do&apos;kon faoliyati to&apos;xtatilgan</p>
          <p className="mt-1 text-xs">Do&apos;kon qayta faollashtirilmaguncha yangi mahsulot joylay olmaysiz.</p>
        </div>
      ) : store.verification_status !== "approved" ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-bold">
            {store.verification_status === "rejected" ? "Do'kon tasdiqlanmadi" : "Do'kon tekshiruv jarayonida"}
          </p>
          <p className="mt-1 text-xs leading-relaxed">
            Mahsulotlaringizni qo&apos;shishingiz va boshqarishingiz mumkin. Do&apos;kon NOMA tomonidan tasdiqlanmaguncha, mahsulotlar xaridorlar katalogida ko&apos;rinmaydi.
          </p>
          {store.rejection_reason && <p className="mt-2 text-xs">Sabab: {store.rejection_reason}</p>}
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-black text-primary">Mahsulotlarim</h1>
        <Link
          href="/sotuvchi/mahsulot-qoshish"
          className="px-4 py-2 rounded-xl bg-accent text-white text-xs font-bold inline-flex items-center gap-1.5"
        >
          <PlusCircle className="w-4 h-4" /> Qo&apos;shish
        </Link>
      </div>
      <SellerProductsClient publicStore={store.status === "active" && store.verification_status === "approved"} products={(products as Product[]) || []} />
    </div>
  );
}
