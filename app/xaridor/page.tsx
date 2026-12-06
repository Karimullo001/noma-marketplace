import React from "react";
import { cookies } from "next/headers";
import { parseLocale, translate, translateCategory } from "@/lib/i18n";
import Link from "next/link";
import { ArrowRight, Bell, Search, ShoppingBag, Store as StoreIcon, Shirt } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ProductCard } from "@/components/xaridor/product-card";
import { getHomepageProductSections } from "@/lib/homepage-products";
import { NomaLogoMark } from "@/components/shared/noma-logo";
import { APP_CONFIG } from "@/lib/config";
import type { Category, Product, Store } from "@/types/database";

export const dynamic = "force-dynamic";

function StorefrontProductGrid({
  products,
  favoriteIds,
}: {
  products: Product[];
  favoriteIds: ReadonlySet<string>;
}) {
  const singleProduct = products.length === 1;

  return (
    <div className={singleProduct
      ? "w-full max-w-xl"
      : "grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-4"}>
      {products.map((product) => (
        <ProductCard
          key={product.id}
          product={product}
          initialFavorited={favoriteIds.has(product.id)}
          variant={singleProduct ? "storefront-wide" : "storefront"}
        />
      ))}
    </div>
  );
}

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
  // The same products stay in the same sections, but new arrivals share one grid.
  const storefrontNewArrivals = [...featuredProducts, ...gridNewArrivals];

  return (
    <div className="min-h-[calc(100dvh-6rem)] bg-[#F6EFE5]">
      <div className="mx-auto max-w-7xl space-y-5 px-4 pb-8 pt-3 sm:px-6 md:pt-6 lg:px-8">
        <header id="noma-storefront-hero" className="relative isolate overflow-hidden rounded-[1.75rem] bg-[#203E33] px-5 pb-5 pt-4 text-[#FFF7EA] sm:px-8 sm:py-6">
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-28 -z-10 h-72 w-72 rounded-full border border-[#F4D5A0]/25 ring-[34px] ring-[#F4D5A0]/10 sm:right-0" />
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <NomaLogoMark size={28} />
              <span className="text-sm font-bold uppercase tracking-[.24em]">{APP_CONFIG.brandName}</span>
            </div>
            <Link
              href="/xaridor/buyurtmalar"
              aria-label={t("notifications")}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#FFF7EA]/40 bg-[#203E33] text-[#FFF7EA] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFF7EA] md:hidden"
            >
              <Bell aria-hidden="true" className="h-5 w-5" />
            </Link>
          </div>
          <p className="mb-1 truncate text-xs font-medium text-[#E9D5B8] md:hidden">
            {t("helloPrefix")}, {greetingName}
          </p>
          <h1 className="max-w-xl font-serif text-[clamp(2rem,8vw,3.5rem)] font-medium leading-[1.06] tracking-tight">
            {t("storefrontHeadline")}
          </h1>
          <p className="mt-2 max-w-md text-sm leading-snug text-[#F0DFC8] sm:text-base">
            {t("storefrontSubtitle")}
          </p>
        </header>

        <div className="!mt-3 space-y-2.5 md:hidden">
          <form action="/xaridor/katalog" method="GET" role="search" className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              name="q"
              aria-label={t("search")}
              placeholder={t("searchPlaceholder")}
              className="h-12 w-full rounded-2xl border border-[#D8CABC] bg-[#FFFBF6] pl-11 pr-3 text-base text-[#201E1A] outline-none placeholder:text-slate-500 focus-visible:ring-2 focus-visible:ring-[#395748]"
            />
          </form>

          <nav aria-label={t("catalog")} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6">
            <Link
              href="/xaridor/katalog"
              className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-[#29483A] px-4 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-white"
            >
              {t("allCategories")}
            </Link>
            {categories.map((cat) => (
              <Link
                key={cat.id}
                href={`/xaridor/katalog?category=${encodeURIComponent(cat.slug)}`}
                className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-[#D8CABC] bg-[#FFFBF6] px-4 text-sm font-medium text-[#201E1A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[#395748]"
              >
                {translateCategory(locale, cat.slug, cat.name)}
              </Link>
            ))}
          </nav>
        </div>

        <section aria-labelledby="noma-new-arrivals" className="!mt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="noma-new-arrivals" className="text-xl font-bold tracking-tight text-[#201E1A]">{t("newArrivalsTitle")}</h2>
            <Link href="/xaridor/katalog?sort=newest" className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold text-[#29483A] hover:underline">
              {t("seeAll")}
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>

          {storefrontNewArrivals.length === 0 ? (
            <div className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-2xl border border-[#DEDAD2] bg-white p-6 text-center text-sm text-slate-600">
              <ShoppingBag aria-hidden="true" className="h-6 w-6 text-[#395748]" />
              {t("noNewProducts")}
            </div>
          ) : (
            <StorefrontProductGrid products={storefrontNewArrivals} favoriteIds={favoriteIds} />
          )}
        </section>

        {/* A product appears only once across the home-page sections. */}
        {gridDiscounts.length > 0 && (
          <section aria-labelledby="noma-secondary-products" className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 id="noma-secondary-products" className="text-xl font-bold tracking-tight text-[#201E1A]">
                {discountProducts.length > 0 ? t("discounts") : t("popularProducts")}
              </h2>
              <Link
                href={discountProducts.length > 0 ? "/xaridor/katalog?discount=1" : "/xaridor/katalog?sort=popular"}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold text-[#29483A] hover:underline"
              >
                {t("seeAll")}
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </div>
            <StorefrontProductGrid products={gridDiscounts} favoriteIds={favoriteIds} />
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
    </div>
  );
}
