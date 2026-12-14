"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ShoppingCart, Sparkles, LayoutGrid, User } from "lucide-react";
import { LocaleSwitcher } from "@/components/shared/locale-switcher";
import { useCartCount } from "@/components/xaridor/marketplace-live";
import { useLocale } from "@/components/shared/locale-provider";
import { telegramSelectionChanged } from "@/lib/telegram/haptics";

export function MobileBottomNav({ cartCount = 0 }: { cartCount?: number }) {
  const pathname = usePathname();
  const visibleCount = useCartCount(cartCount);
  const { t } = useLocale();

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
    <nav className="noma-glass-bottom-nav md:hidden bottom-0 inset-x-0 z-40 rounded-t-3xl px-3 pt-2 pb-2 flex flex-col gap-1">
      <div className="flex justify-end px-2"><LocaleSwitcher /></div>
      <div className="w-full flex items-end justify-around">
      <Link
        href="/xaridor"
        onClick={telegramSelectionChanged}
        className={`noma-tactile-nav-item flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isHome ? "text-[#0F172A]" : "text-slate-400 hover:text-[#0F172A]"
        }`}
      >
        <Home className="w-5 h-5" strokeWidth={isHome ? 2.4 : 1.8} />
        <span className="text-[10px] font-semibold">{t("home")}</span>
      </Link>

      <Link
        href="/xaridor/savat"
        onClick={telegramSelectionChanged}
        className={`noma-tactile-nav-item relative flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isCart ? "text-[#0F172A]" : "text-slate-400 hover:text-[#0F172A]"
        }`}
      >
        <div className="relative">
          <ShoppingCart className="w-5 h-5" strokeWidth={isCart ? 2.4 : 1.8} />
          {visibleCount > 0 && (
            <span className="noma-counter-tick absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#0F172A] text-white text-[9px] font-bold flex items-center justify-center"
              key={visibleCount}>
              {visibleCount > 99 ? "99+" : visibleCount}
            </span>
          )}
        </div>
        <span className="text-[10px] font-semibold">{t("cart")}</span>
      </Link>

      {/* Center elevated AI Stylist button */}
      <Link
        href="/xaridor/ai-stilist"
        onClick={telegramSelectionChanged}
        aria-label={t("aiStylist")}
        className="noma-tactile-nav-item flex flex-col items-center -mt-6 group"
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
        onClick={telegramSelectionChanged}
        className={`noma-tactile-nav-item flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isCatalog ? "text-[#0F172A]" : "text-slate-400 hover:text-[#0F172A]"
        }`}
      >
        <LayoutGrid className="w-5 h-5" strokeWidth={isCatalog ? 2.4 : 1.8} />
        <span className="text-[10px] font-semibold">{t("catalog")}</span>
      </Link>

      <Link
        href="/xaridor/profil"
        onClick={telegramSelectionChanged}
        className={`noma-tactile-nav-item flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isProfile ? "text-[#0F172A]" : "text-slate-400 hover:text-[#0F172A]"
        }`}
      >
        <User className="w-5 h-5" strokeWidth={isProfile ? 2.4 : 1.8} />
        <span className="text-[10px] font-semibold">{t("profile")}</span>
      </Link>
      </div>
    </nav>
  );
}
