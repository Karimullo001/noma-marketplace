"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  ShoppingBag,
  Heart,
  User,
  Menu,
  X,

  LogOut,
  Package,
  Store as StoreIcon,

} from "lucide-react";
import { NomaLogo } from "@/components/shared/noma-logo";
import { createClient } from "@/lib/supabase/client";
import { APP_CONFIG } from "@/lib/config";
import { LocaleSwitcher } from "@/components/shared/locale-switcher";
import { useCartCount } from "@/components/xaridor/marketplace-live";
import { useLocale } from "@/components/shared/locale-provider";
import { translateCategory } from "@/lib/i18n";
import type { Category, Profile } from "@/types/database";

interface XaridorHeaderProps {
  categories: Category[];
  profile: Profile | null;
  cartCount: number;
  favoritesCount: number;
}

export function XaridorHeader({
  categories,
  profile,
  cartCount,
  favoritesCount,
}: XaridorHeaderProps) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const city = APP_CONFIG.defaultCity;

  useEffect(() => {
    let frame: number | null = null;

    const updateScrollState = () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = null;
        setHeaderScrolled(window.scrollY > 40);
      });
    };

    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });

    return () => {
      window.removeEventListener("scroll", updateScrollState);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, []);
  const visibleCount = useCartCount(cartCount);
  const { t, locale } = useLocale();

  const mainCategories = categories.filter((c) => !c.parent_id);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    router.push(q ? `/xaridor/katalog?q=${encodeURIComponent(q)}` : "/xaridor/katalog");
    setMobileOpen(false);
  };

  const handleLogout = async () => {
    const supabase = createClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.push("/xaridor");
    router.refresh();
  };

  return (
    <header className={`sticky top-0 z-40 noma-glass-header ${headerScrolled ? "is-scrolled" : ""}`}>
      {/* Top utility bar */}
      <div className="noma-glass-topbar text-white text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-9 flex items-center justify-end">
          <div className="flex items-center gap-3 sm:gap-4">
            <LocaleSwitcher dark />
            <Link
              href="/sotuvchi"
              className="hidden sm:inline-flex hover:text-accent-200 transition items-center gap-1 font-medium whitespace-nowrap"
            >
              <StoreIcon className="w-3.5 h-3.5 text-accent-400" />
              <span>{t("sellerCabinet")}</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Main header */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="h-18 py-3 flex items-center justify-between gap-4">
          <Link href="/xaridor" className="shrink-0">
            <NomaLogo subtitle={city} />
          </Link>

          {/* Search bar (Desktop) */}
          <form onSubmit={handleSearch} className="flex-1 max-w-2xl hidden md:block">
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="noma-glass-field w-full h-11 rounded-xl pl-11 pr-24 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 bg-accent hover:bg-accent-700 text-white text-xs font-semibold px-4 py-2 rounded-lg transition"
              >
                {t("search")}
              </button>
            </div>
          </form>

          {/* Right actions */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <Link
              href="/xaridor/sevimlilar"
              className="noma-glass-control relative p-2.5 rounded-xl text-primary"
              title={t("favorites")}
            >
              <Heart className="w-5 h-5" />
              {favoritesCount > 0 && (
                <span className="absolute top-1 right-1 bg-rose-500 text-white text-[10px] font-bold min-w-4 h-4 px-1 rounded-full flex items-center justify-center">
                  {favoritesCount}
                </span>
              )}
            </Link>

            <Link
              href="/xaridor/savat"
              className="relative p-2.5 rounded-xl text-primary hover:bg-muted transition"
              title={t("cart")}
            >
              <ShoppingBag className="w-5 h-5" />
              {visibleCount > 0 && (
                <span className="absolute top-1 right-1 bg-accent text-white text-[10px] font-bold min-w-4 h-4 px-1 rounded-full flex items-center justify-center">
                  {visibleCount}
                </span>
              )}
            </Link>

            {profile ? (
              <div className="hidden sm:flex items-center gap-1.5">
                <Link
                  href="/xaridor/buyurtmalar"
                  className="noma-glass-control px-3 py-2 rounded-xl text-xs font-semibold text-primary inline-flex items-center gap-1.5"
                >
                  <Package className="w-3.5 h-3.5 text-accent" />
                  <span>{t("orders")}</span>
                </Link>
                <Link
                  href="/xaridor/profil"
                  className="noma-glass-prism px-3 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                >
                  <User className="w-3.5 h-3.5" />
                  <span className="max-w-[100px] truncate">{profile.full_name}</span>
                </Link>
                <button
                  onClick={handleLogout}
                  className="p-2 rounded-xl text-muted-foreground hover:text-rose-600 hover:bg-rose-50 transition"
                  title={t("logout")}
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <Link
                href="/xaridor/kirish"
                className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                <User className="w-4 h-4" />
                <span>{t("signIn")}</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="md:hidden p-2 rounded-xl text-primary hover:bg-muted"
              aria-label={t("menu")}
            >
              {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {/* Category chips bar (Desktop) */}
        <nav className="noma-glass-tabs hidden md:flex items-center gap-2 p-2 mb-2 rounded-2xl overflow-x-auto text-xs font-medium">
          <Link
            href="/xaridor/katalog"
            className="px-3.5 py-1.5 rounded-full bg-primary text-white whitespace-nowrap hover:bg-primary-800 transition"
          >
            {t("allProducts")}
          </Link>
          {mainCategories.map((cat) => (
            <Link
              key={cat.id}
              href={`/xaridor/katalog?category=${encodeURIComponent(cat.slug)}`}
              className="px-3.5 py-1.5 rounded-full bg-white border border-border text-primary hover:border-accent hover:text-accent whitespace-nowrap transition"
            >
              {translateCategory(locale, cat.slug, cat.name)}
            </Link>
          ))}
        </nav>

        {/* Mobile menu */}
        {mobileOpen && (
          <div className="noma-glass-menu md:hidden my-2 p-4 space-y-4">
            <form onSubmit={handleSearch} className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="noma-glass-field w-full h-10 rounded-xl pl-10 pr-20 text-sm focus:outline-none"
              />
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 bg-accent text-white text-xs font-semibold px-3 py-1.5 rounded-lg"
              >
                {t("search")}
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              <Link
                href="/xaridor/katalog"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-1.5 rounded-full bg-primary text-white text-xs font-semibold"
              >
                {t("catalog")}
              </Link>
              {mainCategories.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/xaridor/katalog?category=${encodeURIComponent(cat.slug)}`}
                  onClick={() => setMobileOpen(false)}
                  className="noma-glass-control px-3 py-1.5 rounded-full text-xs font-medium"
                >
                  {translateCategory(locale, cat.slug, cat.name)}
                </Link>
              ))}
            </div>

            {profile && (
              <div className="pt-2 border-t border-border flex items-center justify-between text-xs">
                <div className="flex gap-3">
                  <Link href="/xaridor/buyurtmalar" onClick={() => setMobileOpen(false)} className="font-semibold text-accent">
                    {t("myOrders")}
                  </Link>
                  <Link href="/xaridor/profil" onClick={() => setMobileOpen(false)} className="font-semibold text-primary">
                    {t("profile")}
                  </Link>
                </div>
                <button onClick={handleLogout} className="text-rose-600 font-semibold">
                  {t("logout")}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
