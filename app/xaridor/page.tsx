import React from "react";
import { cookies } from "next/headers";
import { parseLocale, translate, translateCategory } from "@/lib/i18n";
import Link from "next/link";
import { ArrowRight, Search, Heart, ShoppingBag, Store as StoreIcon, Shirt } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ProductCard } from "@/components/xaridor/product-card";
import { formatPrice } from "@/lib/utils";
import { getHomepageProductSections } from "@/lib/homepage-products";
import { MobileHomeTopbar } from "@/components/xaridor/mobile-home-topbar";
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
  let greetingName = "Xaridor";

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
      const [favRes, profRes] = await Promise.all([
        supabase.from("favorites").select("product_id").eq("user_id", user.id),
        supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
      ]);
      favoriteIds = new Set((favRes.data || []).map((f) => f.product_id));
      if (profRes.data?.full_name) {
        greetingName = profRes.data.full_name;
      }
    }
  }

  const { featuredProducts, gridNewArrivals, gridDiscounts } = getHomepageProductSections(
    newArrivals,
    popularProducts,
    discountProducts
  );

  const coverProduct = featuredProducts[0];
  const coverImage = coverProduct?.images?.[0];
  const editorial = {
    uz: { title: "Namangan modasi", action: "Mahsulotni ko‘rish", catalog: "Katalogni ochish" },
    ru: { title: "Мода Намангана", action: "Смотреть вещь", catalog: "Открыть каталог" },
    en: { title: "Namangan fashion", action: "View the piece", catalog: "Explore the catalog" },
  }[locale];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-8 space-y-6">
      {/* Mobile greeting bar morphs into a restrained glass header on scroll. */}
      <MobileHomeTopbar
        greetingPrefix={t("helloPrefix")}
        greetingName={greetingName}
        welcomeText={t("welcome")}
        notificationLabel={t("notifications")}
      />

      {/* Image 1 Pill Search Bar */}
      <form action="/xaridor/katalog" method="GET" className="relative md:hidden">
        <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          name="q"
          aria-label={t("homeSearchPlaceholder")}
          placeholder={t("homeSearchPlaceholder")}
          className="noma-glass-field w-full h-12 pl-11 pr-4 rounded-xl text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
        />
      </form>

      {/* A distinct editorial cover on phones; desktop keeps its existing carousel. */}
      <section
        aria-labelledby="noma-editorial-title"
        className="relative isolate flex min-h-[280px] flex-col justify-end overflow-hidden rounded-[28px] bg-[#201a1a] px-5 pb-5 pt-20 text-[#fff7ed] md:hidden"
      >
        {coverImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={coverImage} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover object-center" />
        )}
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-[#151111] via-[#151111]/85 to-[#151111]/0" />
        <div className="absolute left-5 top-5 rounded-full bg-[#151111] px-3 py-1.5 text-[10px] font-semibold tracking-[0.24em] text-[#fff7ed]">
          NOMA EDIT
        </div>
        <h2 id="noma-editorial-title" className="max-w-[17ch] break-words font-serif text-[clamp(2rem,9vw,3rem)] font-medium leading-[1] tracking-tight">
          {editorial.title}
        </h2>
        {coverImage && coverProduct && (
          <p className="mt-2 line-clamp-2 max-w-[28ch] text-sm text-[#fff7ed]">{coverProduct.name}</p>
        )}
        <Link
          href={coverImage && coverProduct ? `/xaridor/mahsulot/${coverProduct.slug}` : "/xaridor/katalog"}
          className="mt-4 inline-flex min-h-11 max-w-full items-center gap-3 self-start rounded-full bg-[#fff7ed] px-4 text-sm font-semibold text-[#201a1a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {coverImage ? editorial.action : editorial.catalog}
          <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
        </Link>
      </section>

      {/* Horizontal Category Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar md:hidden">
        <Link
          href="/xaridor/katalog"
          className="shrink-0 px-4 py-2 rounded-full bg-[#0F172A] text-white text-xs font-bold shadow-sm"
        >
          {t("allCategories")}
        </Link>
        {categories.map((cat) => (
          <Link
            key={cat.id}
            href={`/xaridor/katalog?category=${encodeURIComponent(cat.slug)}`}
            className="noma-glass-control shrink-0 px-4 py-2 rounded-full text-[#0F172A] text-xs font-semibold transition"
          >
            {translateCategory(locale, cat.slug, cat.name)}
          </Link>
        ))}
      </div>

      {/* Image 1 Featured Horizontal Carousel */}
      {featuredProducts.length > 0 && (
        <div className={`${coverImage && featuredProducts.length === 1 ? "hidden md:flex" : "flex"} gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x snap-mandatory`}>
          {featuredProducts.map((p, index) => {
            const price = p.discount_price ?? p.base_price;
            const img = p.images?.[0];
            return (
              <Link
                key={p.id}
                href={`/xaridor/mahsulot/${p.slug}`}
                className={`${coverImage && index === 0 ? "hidden md:flex" : "flex"} snap-start shrink-0 w-[82%] sm:w-[340px] bg-white rounded-2xl border border-black/8 shadow-sm overflow-hidden flex-col`}
              >
                <div className="relative aspect-[4/3] w-full bg-[#ECEEF2] overflow-hidden">
                  {img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img} alt={p.name} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      <ShoppingBag className="w-10 h-10 opacity-40" />
                    </div>
                  )}
                  <span className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/95 shadow-sm flex items-center justify-center text-[#0F172A]">
                    <Heart className={`w-4 h-4 ${favoriteIds.has(p.id) ? "fill-rose-500 text-rose-500" : ""}`} />
                  </span>
                </div>

                <div className="p-4 grid grid-cols-2 gap-3 items-center">
                  <div className="min-w-0 pr-2 border-r border-slate-100">
                    <p className="text-[11px] text-slate-400 font-medium">{t("homeNewArrival")}</p>
                    <p className="text-sm font-black text-[#0F172A] truncate">{p.name}</p>
                  </div>
                  <div className="min-w-0 pl-1">
                    <p className="text-[11px] text-slate-400 font-medium">{t("price")}</p>
                    <p className="text-sm font-black text-[#0F172A] truncate">{formatPrice(price)}</p>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* New arrivals product grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-[#0F172A]">{t("newArrivalsTitle")}</h2>
          <Link href="/xaridor/katalog?sort=newest" className="text-xs font-semibold text-slate-500 hover:text-[#0F172A]">
            {t("seeAll")}
          </Link>
        </div>

        {gridNewArrivals.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/70 p-8 text-center text-xs text-slate-500">
            {t("noNewProducts")}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            {gridNewArrivals.map((p) => (
              <ProductCard key={p.id} product={p} initialFavorited={favoriteIds.has(p.id)} />
            ))}
          </div>
        )}
      </section>

      {/* A product appears only once across the home-page sections. */}
      {gridDiscounts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-black text-[#0F172A]">
              {discountProducts.length > 0 ? t("discounts") : t("popularProducts")}
            </h2>
            <Link
              href={discountProducts.length > 0 ? "/xaridor/katalog?discount=1" : "/xaridor/katalog?sort=popular"}
              className="text-xs font-semibold text-slate-500 hover:text-[#0F172A]"
            >
              {t("seeAll")}
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            {gridDiscounts.map((p) => (
              <ProductCard key={p.id} product={p} initialFavorited={favoriteIds.has(p.id)} />
            ))}
          </div>
        </section>
      )}

      {/* AI Stilist Quick Banner */}
      <Link
        href="/xaridor/ai-stilist"
        className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-slate-200/80 shadow-sm hover:shadow-md transition"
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
        className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-[#0F172A] text-white shadow-md hover:bg-[#1E293B] transition"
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
  );
}
