import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ChevronRight,
  Heart,
  Package,
  Store as StoreIcon,
  Sparkles,
  Send,
  User as UserIcon,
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
    supabase.from("stores").select("id", { count: "exact", head: true }).eq("status", "active"),
  ]);

  const prof = profile as Profile | null;
  const displayName = prof?.full_name || "NOMA Xaridor";
  const handleText = prof?.telegram_username
    ? `@${prof.telegram_username}`
    : prof?.email || "NOMA Market";

  const favCount = favRes.count ?? 0;
  const ordCount = ordRes.count ?? 0;
  const storeCount = storeRes.count ?? 0;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-10 space-y-4">
      {/* Image 3 Dark Navy Profile Card */}
      <div className="bg-[#0F172A] text-white rounded-2xl p-5 flex items-center gap-4 shadow-md">
        <div className="w-14 h-14 rounded-2xl border border-white/25 bg-white/10 flex items-center justify-center font-black text-2xl shrink-0">
          N
        </div>
        <div className="min-w-0">
          <h1 className="text-lg font-black truncate">{displayName}</h1>
          <p className="text-xs text-slate-300 truncate">{handleText}</p>
        </div>
      </div>

      {/* Image 3 Logged-in Pill */}
      <div className="bg-white rounded-2xl border border-slate-200/70 px-4 py-3.5 shadow-sm flex items-center gap-3 text-sm">
        <UserIcon className="w-4 h-4 text-slate-400 shrink-0" />
        <span className="text-slate-500 truncate">
          Siz <strong className="text-[#0F172A]">{displayName}</strong> sifatida kirgansiz
        </span>
      </div>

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
          href="/xaridor/katalog"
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

        <a
          href="https://t.me/nomaadmin_bot"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between px-4 py-3.5 hover:bg-slate-50 transition"
        >
          <span className="flex items-center gap-3 text-sm font-medium text-[#0F172A]">
            <Send className="w-4 h-4 text-slate-500" />
            Adminga yozish
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </a>

        <a
          href="https://t.me/noma_marketbot"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between px-4 py-3.5 hover:bg-slate-50 transition"
        >
          <span className="flex items-center gap-3 text-sm font-medium text-[#0F172A]">
            <Send className="w-4 h-4 text-slate-500" />
            NOMA Telegram bot
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </a>
      </div>

      {/* Real Profile / Addresses / Support Forms */}
      {prof && <ProfileClient profile={prof} addresses={(addresses as Address[]) || []} />}
    </div>
  );
}
