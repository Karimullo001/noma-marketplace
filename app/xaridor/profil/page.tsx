import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ChevronRight,
  Heart,
  Package,
  Store as StoreIcon,
  Sparkles,
} from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ProfileClient } from "@/components/xaridor/profile-client";
import type { Address, Profile } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function XaridorProfilPage() {
  const supabase = await createServerSupabaseClient();
  if (!supabase) redirect("/xaridor/kirish");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/xaridor/kirish?next=/xaridor/profil");

  const [{ data: profile }, { data: addresses }, favRes, ordRes, storeRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("addresses").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
    supabase.from("favorites").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("customer_id", user.id),
    supabase
      .from("stores")
      .select("id", { count: "exact", head: true })
      .eq("status", "active")
      .eq("verification_status", "approved"),
  ]);

  const prof = profile as Profile | null;
  const favCount = favRes.count ?? 0;
  const ordCount = ordRes.count ?? 0;
  const storeCount = storeRes.count ?? 0;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-10 space-y-4">
      {/* Image 3 Menu List Card */}
      <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm divide-y divide-slate-100 overflow-hidden">
        <Link
          href="/xaridor/sevimlilar"
          className="flex items-center justify-between px-4 py-3.5 hover:bg-slate-50 transition"
        >
          <span className="flex items-center gap-3 text-sm font-medium text-[#0F172A]">
            <Heart className="w-4 h-4 text-slate-500" />
            Saralanganlar
          </span>
          <span className="flex items-center gap-1.5 text-xs text-slate-400 font-semibold">
            {favCount}
            <ChevronRight className="w-4 h-4" />
          </span>
        </Link>

        <Link
          href="/xaridor/buyurtmalar"
          className="flex items-center justify-between px-4 py-3.5 hover:bg-slate-50 transition"
        >
          <span className="flex items-center gap-3 text-sm font-medium text-[#0F172A]">
            <Package className="w-4 h-4 text-slate-500" />
            Buyurtmalarim
          </span>
          <span className="flex items-center gap-1.5 text-xs text-slate-400 font-semibold">
            {ordCount}
            <ChevronRight className="w-4 h-4" />
          </span>
        </Link>

        <Link
          href="/xaridor/katalog?filters=1#dokonlar"
          className="flex items-center justify-between px-4 py-3.5 hover:bg-slate-50 transition"
        >
          <span className="flex items-center gap-3 text-sm font-medium text-[#0F172A]">
            <StoreIcon className="w-4 h-4 text-slate-500" />
            Do&apos;konlar
          </span>
          <span className="flex items-center gap-1.5 text-xs text-slate-400 font-semibold">
            {storeCount}
            <ChevronRight className="w-4 h-4" />
          </span>
        </Link>

        <Link
          href="/xaridor/ai-stilist"
          className="flex items-center justify-between px-4 py-3.5 hover:bg-slate-50 transition"
        >
          <span className="flex items-center gap-3 text-sm font-medium text-[#0F172A]">
            <Sparkles className="w-4 h-4 text-amber-500" />
            AI Stilist
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </Link>

        <Link href="/xaridor/profil/obunalar" className="flex items-center justify-between px-4 py-3.5 hover:bg-slate-50 transition">
          <span className="flex items-center gap-3 text-sm font-medium text-[#0F172A]"><Sparkles className="w-4 h-4 text-amber-500" />Obunalar</span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </Link>
      </div>

      {/* Real Profile / Addresses / Support Forms */}
      {prof && <ProfileClient profile={prof} addresses={(addresses as Address[]) || []} />}
    </div>
  );
}
