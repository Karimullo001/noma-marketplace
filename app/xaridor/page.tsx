import React from "react";
import { cookies } from "next/headers";
import { parseLocale, translate, translateCategory } from "@/lib/i18n";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Bell, Search, ShoppingBag, Store as StoreIcon, Shirt } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ProductCard } from "@/components/xaridor/product-card";
import { getHomepageProductSections } from "@/lib/homepage-products";
import { NomaLogoMark } from "@/components/shared/noma-logo";
import { APP_CONFIG } from "@/lib/config";
import type { Category, Product, Store } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function XaridorHomePage() {
  const locale = parseLocale(cookies().get("noma_locale")?.value);
  const t = (key: import("@/lib/i18n").TranslationKey) => translate(locale, key);
  const supabase = await createServerSupabaseClient();

  let categories: Category[] = [];
  let newArrivals: Product[] = [];
  let popularProducts: Product[] = [];
  let discountProducts: Product[] = [];
  let stores: Store[] = [];
  let favoriteIds = new Set<string>();

  if (supabase) {
    const [catRes, newRes, popRes, discRes, storeRes, userRes] = await Promise.all([
      supabase.from("categories").select("*").is("parent_id", null).eq("is_active", true).order("display_order"),
      supabase
        .from("products")
        .select("*, store:stores!inner(id, name, slug, description, logo_url, address, city, category, phone, social_links, status, verification_status, rating, review_count, avg_rating, fulfillment_rate, completed_orders_count, storefront_photo_url, working_hours, delivery_mode, max_delivery_km, delivery_fee_zones, free_delivery_over_uzs), brand:brands(*), variants:product_variants(*)")
        .eq("is_active", true)
        .eq("is_archived", false)
        .eq("store.status", "active")
        .eq("store.verification_status", "approved")
        .eq("moderation_status", "approved")
        .eq("hidden_due_to_reports", false)
        .order("created_at", { ascending: false })
        .limit(8),
      supabase
        .from("products")
        .select("*, store:stores!inner(id, name, slug, description, logo_url, address, city, category, phone, social_links, status, verification_status, rating, review_count, avg_rating, fulfillment_rate, completed_orders_count, storefront_photo_url, working_hours, delivery_mode, max_delivery_km, delivery_fee_zones, free_delivery_over_uzs), brand:brands(*), variants:product_variants(*)")
        .eq("is_active", true)
        .eq("is_archived", false)
        .eq("store.status", "active")
        .eq("store.verification_status", "approved")
        .eq("moderation_status", "approved")
        .eq("hidden_due_to_reports", false)
        .order("sales_count", { ascending: false })
        .limit(8),
      supabase
        .from("products")
        .select("*, store:stores!inner(id, name, slug, description, logo_url, address, city, category, phone, social_links, status, verification_status, rating, review_count, avg_rating, fulfillment_rate, completed_orders_count, storefront_photo_url, working_hours, delivery_mode, max_delivery_km, delivery_fee_zones, free_delivery_over_uzs), brand:brands(*), variants:product_variants(*)")
        .eq("is_active", true)
        .eq("is_archived", false)
        .eq("store.status", "active")
        .eq("store.verification_status", "approved")
        .eq("moderation_status", "approved")
        .eq("hidden_due_to_reports", false)
        .not("discount_price", "is", null)
        .order("created_at", { ascending: false })
        .limit(8),
      supabase.from("stores").select("id, name, slug, logo_url, city, category, rating, review_count, avg_rating").eq("status", "active").eq("verification_status", "approved").order("rating", { ascending: false }).limit(20),
      supabase.auth.getUser(),
    ]);

    categories = (catRes.data as Category[]) || [];
    newArrivals = (newRes.data as Product[]) || [];
    popularProducts = (popRes.data as Product[]) || [];
    discountProducts = (discRes.data as Product[]) || [];
    stores = (storeRes.data as unknown as Store[]) || [];

    const user = userRes.data?.user;
    if (user) {
      const { data: favorites } = await supabase.from("favorites").select("product_id").eq("user_id", user.id);
      favoriteIds = new Set((favorites || []).map((f) => f.product_id));
    }
  }

  const { featuredProducts, gridNewArrivals, gridDiscounts } = getHomepageProductSections(
    newArrivals,
    popularProducts,
    discountProducts
  );

  const editorialArrivals = [...featuredProducts, ...gridNewArrivals];

  return (
    <div className="noma-editorial-home">
      <div className="noma-editorial-masthead md:hidden">
        <Link href="/xaridor" className="noma-editorial-wordmark">
          <NomaLogoMark size={30} />
          <span>{APP_CONFIG.brandName}</span>
        </Link>
        <Link href="/xaridor/buyurtmalar" aria-label={t("notifications")} className="noma-editorial-icon">
          <Bell aria-hidden="true" className="h-[18px] w-[18px]" />
        </Link>
      </div>

      <section id="noma-fashion-editorial" className="noma-editorial-hero" aria-labelledby="noma-fashion-title">
        <div className="noma-editorial-copy">
          <p className="noma-editorial-kicker">NOMA / NAMANGAN</p>
          <h1 id="noma-fashion-title"><span>{t("editorialLead")}</span> {t("editorialHeadline")}</h1>
          <p className="noma-editorial-intro">{t("editorialDescription")}</p>
          <Link href="/xaridor/katalog" className="noma-editorial-action">
            {t("editorialDiscover")}
            <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </Link>
        </div>
        <div className="noma-editorial-art">
          <div className="noma-editorial-photo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/noma-editorial/hero.webp" alt="" width={660} height={880} fetchPriority="high" />
          </div>
          <span className="noma-editorial-stamp" aria-hidden="true">NOMA<span>UZ / NAMANGAN</span></span>
        </div>
      </section>

      <div className="noma-editorial-ribbon" aria-hidden="true">
        <span>NOMA / NAMANGAN</span><span>✦</span><span>{t("editorialRibbon")}</span><span>✦</span><span>NOMA / NAMANGAN</span>
      </div>

      <div className="noma-editorial-body">
        <form action="/xaridor/katalog" method="GET" role="search" className="noma-editorial-search">
          <Search aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
          <input type="search" name="q" aria-label={t("search")} placeholder={t("homeSearchPlaceholder")} />
        </form>
        <nav aria-label={t("catalog")} className="noma-editorial-categories no-scrollbar">
          <Link className="noma-editorial-category-all" href="/xaridor/katalog">
            {t("allCategories")} <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          </Link>
          {categories.map((cat) => (
            <Link key={cat.id} href={`/xaridor/katalog?category=${encodeURIComponent(cat.slug)}`}>
              <span aria-hidden="true">✦</span> {translateCategory(locale, cat.slug, cat.name)}
            </Link>
          ))}
        </nav>

        <section aria-labelledby="noma-new-arrivals" className="space-y-4">
          <div className="noma-editorial-section-heading">
            <h2 id="noma-new-arrivals">{t("newArrivalsTitle")}</h2>
            <Link href="/xaridor/katalog?sort=newest">
              {t("seeAll")} <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0" />
            </Link>
          </div>
          {editorialArrivals.length === 0 ? (
            <div className="noma-editorial-empty">
              <ShoppingBag aria-hidden="true" className="h-6 w-6" />
              {t("noNewProducts")}
            </div>
          ) : (
            <div className={`noma-editorial-grid ${editorialArrivals.length === 1 ? "is-single" : ""}`}>
              {editorialArrivals.map((p) => (
                <ProductCard key={p.id} product={p} initialFavorited={favoriteIds.has(p.id)} />
              ))}
            </div>
          )}
        </section>

        {/* A product appears only once across the home-page sections. */}
        {gridDiscounts.length > 0 && (
          <section className="space-y-3">
            <div className="noma-editorial-section-heading">
              <h2>
                {discountProducts.length > 0 ? t("discounts") : t("popularProducts")}
              </h2>
              <Link
                href={discountProducts.length > 0 ? "/xaridor/katalog?discount=1" : "/xaridor/katalog?sort=popular"}
                className="text-xs font-semibold text-slate-500 hover:text-[#0F172A]"
              >
                {t("seeAll")}
              </Link>
            </div>
            <div className={`noma-editorial-grid ${gridDiscounts.length === 1 ? "is-single" : ""}`}>
              {gridDiscounts.map((p) => (
                <ProductCard key={p.id} product={p} initialFavorited={favoriteIds.has(p.id)} />
              ))}
            </div>
          </section>
        )}

        {/* AI Stilist Quick Banner */}
        <Link
          href="/xaridor/ai-stilist"
          className="noma-editorial-feature noma-editorial-feature-light"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary text-white flex items-center justify-center shrink-0">
              <Shirt className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-black text-[#0F172A]">{t("aiStylistTitle")}</p>
              <p className="text-[11px] text-slate-500">{t("aiStylistDescription")}</p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
        </Link>

        {/* Image 2 Dark Navy Stores Banner (real DB store count) */}
        <Link
          href="/xaridor/katalog"
          className="noma-editorial-feature noma-editorial-feature-dark"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <StoreIcon className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-black truncate">
                {stores.length} {t("activeStores")}
              </p>
              <p className="text-[11px] text-slate-300 truncate">
  Tasdiqlangan do&apos;konlar va mahsulotlar
              </p>
            </div>
          </div>
          <ArrowRight className="w-5 h-5 text-slate-300 shrink-0" />
        </Link>
      </div>
    </div>
  );
}
