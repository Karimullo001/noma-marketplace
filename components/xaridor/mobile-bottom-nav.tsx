"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ShoppingCart, Sparkles, LayoutGrid, User } from "lucide-react";

export function MobileBottomNav({ cartCount = 0 }: { cartCount?: number }) {
  const pathname = usePathname();

  const isHome = pathname === "/xaridor";
  const isCart = Boolean(pathname?.startsWith("/xaridor/savat"));
  const isAi = Boolean(pathname?.startsWith("/xaridor/ai-stilist"));
  const isCatalog = Boolean(pathname?.startsWith("/xaridor/katalog"));
  const isProfile = Boolean(
    pathname?.startsWith("/xaridor/profil") ||
      pathname?.startsWith("/xaridor/buyurtmalar") ||
      pathname?.startsWith("/xaridor/sevimlilar")
  );

  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/80 rounded-t-3xl px-3 pt-2 pb-2.5 flex items-end justify-around shadow-[0_-6px_24px_rgba(15,23,42,0.08)]">
      <Link
        href="/xaridor"
        className={`flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isHome ? "text-[#0F172A]" : "text-slate-400 hover:text-[#0F172A]"
        }`}
      >
        <Home className="w-5 h-5" strokeWidth={isHome ? 2.4 : 1.8} />
        <span className="text-[10px] font-semibold">Asosiy</span>
      </Link>

      <Link
        href="/xaridor/savat"
        className={`relative flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isCart ? "text-[#0F172A]" : "text-slate-400 hover:text-[#0F172A]"
        }`}
      >
        <div className="relative">
          <ShoppingCart className="w-5 h-5" strokeWidth={isCart ? 2.4 : 1.8} />
          {cartCount > 0 && (
            <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#0F172A] text-white text-[9px] font-bold flex items-center justify-center">
              {cartCount > 99 ? "99+" : cartCount}
            </span>
          )}
        </div>
        <span className="text-[10px] font-semibold">Savat</span>
      </Link>

      {/* Center elevated AI Stylist button */}
      <Link
        href="/xaridor/ai-stilist"
        aria-label="AI Stilist"
        className="flex flex-col items-center -mt-6 group"
      >
        <div
          className={`w-13 h-13 w-[52px] h-[52px] rounded-2xl flex items-center justify-center shadow-lg transition-transform active:scale-95 ${
            isAi
              ? "bg-[#1E293B] ring-4 ring-slate-200 text-amber-300"
              : "bg-[#0F172A] text-white shadow-slate-900/25"
          }`}
        >
          <Sparkles className="w-6 h-6" strokeWidth={2} />
        </div>
        <span className={`text-[10px] font-bold mt-1 ${isAi ? "text-[#0F172A]" : "text-slate-500"}`}>
          AI Stilist
        </span>
      </Link>

      <Link
        href="/xaridor/katalog"
        className={`flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isCatalog ? "text-[#0F172A]" : "text-slate-400 hover:text-[#0F172A]"
        }`}
      >
        <LayoutGrid className="w-5 h-5" strokeWidth={isCatalog ? 2.4 : 1.8} />
        <span className="text-[10px] font-semibold">Katalog</span>
      </Link>

      <Link
        href="/xaridor/profil"
        className={`flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isProfile ? "text-[#0F172A]" : "text-slate-400 hover:text-[#0F172A]"
        }`}
      >
        <User className="w-5 h-5" strokeWidth={isProfile ? 2.4 : 1.8} />
        <span className="text-[10px] font-semibold">Profil</span>
      </Link>
    </nav>
  );
}
