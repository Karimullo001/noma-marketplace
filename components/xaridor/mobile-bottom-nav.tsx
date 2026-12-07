"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ShoppingCart, Sparkles, LayoutGrid, User } from "lucide-react";
import { MobileLanguageSwitcher } from "@/components/xaridor/mobile-language-switcher";
import { useLocale } from "@/components/shared/locale-provider";
import { telegramSelectionChanged } from "@/lib/telegram/haptics";

export function MobileBottomNav({ cartCount = 0 }: { cartCount?: number }) {
  const pathname = usePathname();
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
    <nav className="noma-glass-bottom-nav noma-frosted-dock md:hidden bottom-0 inset-x-0 z-40 rounded-t-3xl px-3 pt-2 pb-2 flex flex-col gap-1">
      <div className="flex justify-end px-2"><MobileLanguageSwitcher /></div>
      <div className="noma-frosted-tabs w-full">
      <Link
        href="/xaridor"
        aria-current={isHome ? "page" : undefined}
        onClick={telegramSelectionChanged}
        className={`noma-tactile-nav-item flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isHome ? "text-[#0F172A]" : "text-[#4a524e] hover:text-[#0F172A]"
        }`}
      >
        <Home className="w-5 h-5" strokeWidth={isHome ? 2.4 : 1.8} />
        <span className="text-[10px] font-semibold">{t("home")}</span>
      </Link>

      <Link
        href="/xaridor/savat"
        aria-current={isCart ? "page" : undefined}
        onClick={telegramSelectionChanged}
        className={`noma-tactile-nav-item relative flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isCart ? "text-[#0F172A]" : "text-[#4a524e] hover:text-[#0F172A]"
        }`}
      >
        <div className="relative">
          <ShoppingCart className="w-5 h-5" strokeWidth={isCart ? 2.4 : 1.8} />
          {cartCount > 0 && (
            <span className="noma-counter-tick absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#0F172A] text-white text-[9px] font-bold flex items-center justify-center"
              key={cartCount}>
              {cartCount > 99 ? "99+" : cartCount}
            </span>
          )}
        </div>
        <span className="text-[10px] font-semibold">{t("cart")}</span>
      </Link>

      {/* Center elevated AI Stylist button */}
      <Link
        href="/xaridor/ai-stilist"
        aria-current={isAi ? "page" : undefined}
        onClick={telegramSelectionChanged}
        aria-label={t("aiStylist")}
        className="noma-tactile-nav-item flex flex-col items-center -mt-6 group"
      >
        <div
          className={`w-[52px] h-[52px] rounded-2xl flex items-center justify-center shadow-lg motion-safe:transition-transform motion-safe:active:scale-95 ${
            isAi
              ? "bg-[#1E293B] ring-4 ring-slate-200 text-amber-300"
              : "bg-[#0F172A] text-white shadow-slate-900/25"
          }`}
        >
          <Sparkles className="w-6 h-6" strokeWidth={2} />
        </div>
        <span className={`text-[10px] font-bold mt-1 ${isAi ? "text-[#0F172A]" : "text-[#4a524e]"}`}>
          AI Stilist
        </span>
      </Link>

      <Link
        href="/xaridor/katalog"
        aria-current={isCatalog ? "page" : undefined}
        onClick={telegramSelectionChanged}
        className={`noma-tactile-nav-item flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isCatalog ? "text-[#0F172A]" : "text-[#4a524e] hover:text-[#0F172A]"
        }`}
      >
        <LayoutGrid className="w-5 h-5" strokeWidth={isCatalog ? 2.4 : 1.8} />
        <span className="text-[10px] font-semibold">{t("catalog")}</span>
      </Link>

      <Link
        href="/xaridor/profil"
        aria-current={isProfile ? "page" : undefined}
        onClick={telegramSelectionChanged}
        className={`noma-tactile-nav-item flex flex-col items-center gap-0.5 px-3 py-1 transition ${
          isProfile ? "text-[#0F172A]" : "text-[#4a524e] hover:text-[#0F172A]"
        }`}
      >
        <User className="w-5 h-5" strokeWidth={isProfile ? 2.4 : 1.8} />
        <span className="text-[10px] font-semibold">{t("profile")}</span>
      </Link>
      </div>
    </nav>
  );
}
