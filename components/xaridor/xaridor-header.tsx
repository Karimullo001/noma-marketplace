"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  Heart,
  LogOut,
  Menu,
  Package,
  Search,
  ShoppingBag,
  Store as StoreIcon,
  User,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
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

  const mainCategories = categories.filter((category) => !category.parent_id);
  const firstName = profile?.full_name?.trim().split(/\s+/)[0] || "mehmon";

  const handleSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = searchQuery.trim();
    router.push(query ? `/xaridor/katalog?q=${encodeURIComponent(query)}` : "/xaridor/katalog");
    setMobileOpen(false);
  };

  const handleLogout = async () => {
    const supabase = createClient();
    if (supabase) await supabase.auth.signOut();
    setMobileOpen(false);
    router.push("/xaridor");
    router.refresh();
  };

  return (
    <header className="buyer-header">
      <div className="buyer-header-inner">
        <div className="buyer-header-top">
          <Link href="/xaridor" className="buyer-brand" aria-label="NOMA bosh sahifa">
            <span className="buyer-brand-mark" aria-hidden="true">N</span>
            <span className="buyer-greeting">
              <small>Salom, {firstName}</small>
              <strong>Xush kelibsiz</strong>
            </span>
          </Link>

          <div className="buyer-header-actions">
            <Link
              href="/xaridor/buyurtmalar"
              className="buyer-icon-link"
              title="Buyurtmalar va bildirishnomalar"
              aria-label="Buyurtmalar va bildirishnomalar"
            >
              <Bell />
            </Link>
            <Link
              href="/xaridor/sevimlilar"
              className="buyer-icon-link buyer-desktop-only"
              title="Sevimlilar"
              aria-label="Sevimlilar"
            >
              <Heart />
              {favoritesCount > 0 && <span className="buyer-count-badge">{favoritesCount > 99 ? "99+" : favoritesCount}</span>}
            </Link>
            <Link
              href="/xaridor/savat"
              className="buyer-icon-link"
              title="Savat"
              aria-label={`Savat, ${cartCount} ta mahsulot`}
            >
              <ShoppingBag />
              {cartCount > 0 && <span className="buyer-count-badge">{cartCount > 99 ? "99+" : cartCount}</span>}
            </Link>

            {profile ? (
              <div className="hidden md:flex items-center gap-2">
                <Link href="/xaridor/buyurtmalar" className="buyer-icon-link" title="Buyurtmalarim" aria-label="Buyurtmalarim">
                  <Package />
                </Link>
                <Link href="/xaridor/profil" className="buyer-profile-action">
                  <User className="w-4 h-4" />
                  <span className="max-w-[120px] truncate">{profile.full_name || "Profil"}</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="buyer-icon-link"
                  title="Chiqish"
                  aria-label="Chiqish"
                >
                  <LogOut />
                </button>
              </div>
            ) : (
              <Link href="/xaridor/kirish" className="buyer-profile-action buyer-desktop-only">
                <User className="w-4 h-4" />
                Kirish
              </Link>
            )}

            <button
              type="button"
              className="buyer-menu-toggle md:hidden"
              onClick={() => setMobileOpen((open) => !open)}
              aria-label={mobileOpen ? "Menyuni yopish" : "Menyuni ochish"}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        <div className="buyer-search-row">
          <form onSubmit={handleSearch} className="buyer-search">
            <Search className="buyer-search-icon" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Kiyim, poyabzal yoki do'konni qidiring..."
              aria-label="Mahsulot qidirish"
            />
            <button type="submit" className="buyer-search-submit" aria-label="Qidirish">
              <Search className="w-4 h-4" />
            </button>
          </form>
        </div>

        <nav className="buyer-category-nav" aria-label="Mahsulot kategoriyalari">
          <Link href="/xaridor/katalog" className="buyer-category-chip is-active">
            Barchasi
          </Link>
          {mainCategories.map((category) => (
            <Link
              key={category.id}
              href={`/xaridor/katalog?category=${encodeURIComponent(category.slug)}`}
              className="buyer-category-chip"
            >
              {category.name}
            </Link>
          ))}
          <Link href="/xaridor/katalog?discount=1" className="buyer-category-chip">
            Chegirmalar
          </Link>
        </nav>

        {mobileOpen && (
          <div className="buyer-mobile-menu md:hidden">
            <Link href="/xaridor/katalog" onClick={() => setMobileOpen(false)}>Katalog</Link>
            <Link href="/xaridor/sevimlilar" onClick={() => setMobileOpen(false)}>Sevimlilar</Link>
            <Link href="/xaridor/buyurtmalar" onClick={() => setMobileOpen(false)}>Buyurtmalarim</Link>
            <Link href="/xaridor/profil" onClick={() => setMobileOpen(false)}>Profil</Link>
            <Link href="/xaridor/ai-stilist" onClick={() => setMobileOpen(false)}>AI Stilist</Link>
            <Link href="/sotuvchi" onClick={() => setMobileOpen(false)}>
              <span className="inline-flex items-center gap-2"><StoreIcon className="w-4 h-4" /> Sotuvchi kabineti</span>
            </Link>
            {profile ? (
              <button type="button" onClick={handleLogout} className="w-full px-2 py-3 text-left text-sm font-semibold text-rose-600">
                Chiqish
              </button>
            ) : (
              <Link href="/xaridor/kirish" onClick={() => setMobileOpen(false)}>Kirish</Link>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
