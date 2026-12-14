import React from "react";
import { cookies } from "next/headers";
import { parseLocale, translate, translateCategory } from "@/lib/i18n";
import Link from "next/link";
import { Search, SlidersHorizontal, ShoppingBag } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ProductCard } from "@/components/xaridor/product-card";
import { MobileFilterSheet } from "@/components/xaridor/mobile-filter-sheet";
import type { Brand, Category, Product, Store } from "@/types/database";

export const dynamic = "force-dynamic";

interface SearchParams {
  q?: string;
  category?: string;
  gender?: string;
  store?: string;
  brand?: string;
  size?: string;
  color?: string;
  minPrice?: string;
  maxPrice?: string;
  minRating?: string;
  inStock?: string;
  discount?: string;
  sort?: string;
  filters?: string;
}

export default async function KatalogPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const locale = parseLocale(cookies().get("noma_locale")?.value);
  const t = (key: import("@/lib/i18n").TranslationKey) => translate(locale, key);
  const supabase = await createServerSupabaseClient();

  let allActiveProducts: Product[] = [];
  let products: Product[] = [];
  let categories: Category[] = [];
  let stores: Store[] = [];
  let brands: Brand[] = [];
  let favoriteIds = new Set<string>();

  if (supabase) {
    const [catRes, storeRes, brandRes, prodRes, userRes] = await Promise.all([
      supabase.from("categories").select("*").eq("is_active", true).order("display_order"),
      supabase.from("stores").select("id, name, slug, logo_url, city, category, rating, review_count, avg_rating").eq("status", "active").eq("verification_status", "approved").order("name"),
      supabase.from("brands").select("*").order("name"),
      supabase
        .from("products")
        .select("*, store:stores!inner(id, name, slug, description, logo_url, address, city, category, phone, social_links, status, verification_status, rating, review_count, avg_rating, fulfillment_rate, completed_orders_count, storefront_photo_url, working_hours, delivery_mode, max_delivery_km, delivery_fee_zones, free_delivery_over_uzs), category:categories(*), brand:brands(*), variants:product_variants(*)")
        .eq("is_active", true)
        .eq("is_archived", false)
        .eq("store.status", "active")
        .eq("store.verification_status", "approved")
        .eq("moderation_status", "approved")
        .eq("hidden_due_to_reports", false),
      supabase.auth.getUser(),
    ]);

    categories = (catRes.data as Category[]) || [];
    stores = (storeRes.data as unknown as Store[]) || [];
    brands = (brandRes.data as Brand[]) || [];
    allActiveProducts = (prodRes.data as Product[]) || [];
    let rows = [...allActiveProducts];

    if (userRes.data?.user) {
      const { data: favs } = await supabase
        .from("favorites")
        .select("product_id")
        .eq("user_id", userRes.data.user.id);
      favoriteIds = new Set((favs || []).map((f) => f.product_id));
    }

    const q = typeof searchParams.q === "string" ? searchParams.q.trim().toLowerCase() : "";
    if (q) {
      rows = rows.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.brand?.name.toLowerCase().includes(q) ||
          p.store?.name.toLowerCase().includes(q)
      );
    }

    if (searchParams.category) {
      const targetCat = categories.find((c) => c.slug === searchParams.category);
      if (targetCat) {
        const childIds = categories.filter((c) => c.parent_id === targetCat.id).map((c) => c.id);
        const validIds = new Set([targetCat.id, ...childIds]);
        rows = rows.filter((p) => validIds.has(p.category_id));
      }
    }

    if (searchParams.gender) {
      rows = rows.filter((p) => p.gender === searchParams.gender || p.gender === "unisex");
    }

    if (searchParams.store) {
      rows = rows.filter((p) => p.store_id === searchParams.store);
    }

    if (searchParams.brand) {
      rows = rows.filter((p) => p.brand_id === searchParams.brand);
    }

    if (typeof searchParams.size === "string" && searchParams.size) {
      const s = searchParams.size.toLowerCase();
      rows = rows.filter((p) =>
        (p.variants || []).some((v) => v.size.toLowerCase() === s && v.stock_quantity > 0)
      );
    }

    if (typeof searchParams.color === "string" && searchParams.color) {
      const c = searchParams.color.toLowerCase();
      rows = rows.filter((p) =>
        (p.variants || []).some((v) => v.color.toLowerCase().includes(c) && v.stock_quantity > 0)
      );
    }

    if (searchParams.minPrice) {
      const min = Number(searchParams.minPrice);
      if (!Number.isNaN(min)) rows = rows.filter((p) => (p.discount_price ?? p.base_price) >= min);
    }

    if (searchParams.maxPrice) {
      const max = Number(searchParams.maxPrice);
      if (!Number.isNaN(max)) rows = rows.filter((p) => (p.discount_price ?? p.base_price) <= max);
    }

    if (searchParams.minRating) {
      const r = Number(searchParams.minRating);
      if (!Number.isNaN(r)) rows = rows.filter((p) => Number(p.rating) >= r);
    }

    if (searchParams.inStock === "1") {
      rows = rows.filter((p) => (p.variants || []).some((v) => v.stock_quantity > 0));
    }

    if (searchParams.discount === "1") {
      rows = rows.filter((p) => p.discount_price != null && p.discount_price < p.base_price);
    }

    const sort = searchParams.sort || "recommended";
    if (sort === "price_asc") {
      rows.sort((a, b) => (a.discount_price ?? a.base_price) - (b.discount_price ?? b.base_price));
    } else if (sort === "price_desc") {
      rows.sort((a, b) => (b.discount_price ?? b.base_price) - (a.discount_price ?? a.base_price));
    } else if (sort === "newest") {
      rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    } else if (sort === "popular") {
      rows.sort((a, b) => b.sales_count - a.sales_count);
    } else if (sort === "rating") {
      rows.sort((a, b) => Number(b.rating) - Number(a.rating));
    }

    products = rows;
  }

  const topCategories = categories.filter((c) => !c.parent_id);
  const categoryStats = topCategories.map((cat) => {
    const childIds = categories.filter((c) => c.parent_id === cat.id).map((c) => c.id);
    const validIds = new Set([cat.id, ...childIds]);
    const catProducts = allActiveProducts.filter((p) => validIds.has(p.category_id));
    const sampleImg = catProducts.find((p) => p.images?.[0])?.images?.[0] || null;
    return { cat, count: catProducts.length, sampleImg };
  });

  const hasActiveFilter = Boolean(
    searchParams.q ||
      searchParams.category ||
      searchParams.gender ||
      searchParams.store ||
      searchParams.brand ||
      searchParams.size ||
      searchParams.color ||
      searchParams.minPrice ||
      searchParams.maxPrice ||
      searchParams.discount === "1"
  );

  const showFilterForm = searchParams.filters === "1";
  const filterCloseParams = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (key !== "filters" && typeof value === "string" && value.length > 0) {
      filterCloseParams.set(key, value);
    }
  }
  const filterCloseQuery = filterCloseParams.toString();
  const filterCloseHref = filterCloseQuery
    ? `/xaridor/katalog?${filterCloseQuery}`
    : "/xaridor/katalog";
  const filterToggleParams = new URLSearchParams(filterCloseParams);
  if (!showFilterForm) filterToggleParams.set("filters", "1");
  const filterToggleHref = filterToggleParams.toString()
    ? `/xaridor/katalog?${filterToggleParams.toString()}`
    : "/xaridor/katalog";

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-10 space-y-5">
      {/* Image 7 Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black text-[#0F172A]">{t("catalog")}</h1>
          {hasActiveFilter && (
            <p className="text-xs text-slate-500 mt-0.5">
              {t("found")} <strong className="text-[#0F172A]">{products.length} {t("productsCount")}</strong>
            </p>
          )}
        </div>
        <Link
          href={filterToggleHref}
          aria-label={t("filterLabel")}
          className={`noma-tactile-choice w-10 h-10 rounded-full border shadow-sm flex items-center justify-center transition ${
            showFilterForm
              ? "bg-[#0F172A] text-white border-[#0F172A]"
              : "bg-white text-[#0F172A] border-slate-200/70"
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
        </Link>
      </div>

      {/* Image 7 Search Bar */}
      <form action="/xaridor/katalog" method="GET" className="relative">
        {Array.from(filterCloseParams).filter(([key]) => key !== "q").map(([key,value]) =>
          <input key={key} type="hidden" name={key} value={value} />)}
        <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          name="q"
          defaultValue={searchParams.q || ""}
          placeholder={t("searchPlaceholder")}
          className="w-full h-12 pl-11 pr-4 rounded-2xl bg-white border border-slate-200/70 shadow-sm text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F172A]/15"
        />
      </form>

      {/* Expandable Filter Form (always visible on lg desktop, toggleable on mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        <MobileFilterSheet open={showFilterForm} closeHref={filterCloseHref}>
          <form
            method="GET"
            action="/xaridor/katalog"
            className={`${showFilterForm ? "block" : "hidden lg:block"} bg-white p-5 rounded-2xl border border-slate-200/70 shadow-sm space-y-4 lg:sticky lg:top-24`}
          >
          {["q", "gender", "minRating"].map(key => filterCloseParams.has(key) ?
            <input key={key} type="hidden" name={key} value={filterCloseParams.get(key) ?? ""} /> : null)}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <span className="text-sm font-bold text-[#0F172A] inline-flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4" />
              {t("filterLabel")}
            </span>
            <Link href="/xaridor/katalog" className="text-xs text-slate-500 hover:text-[#0F172A] font-medium">
              {t("clearFilters")}
            </Link>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#0F172A] block mb-1">{t("sortBy")}</label>
            <select
              name="sort"
              defaultValue={searchParams.sort || "recommended"}
              className="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-slate-50"
            >
              <option value="recommended">{t("recommended")}</option>
              <option value="price_asc">{t("priceLowHigh")}</option>
              <option value="price_desc">{t("priceHighLow")}</option>
              <option value="newest">{t("newestFirst")}</option>
              <option value="popular">{t("popularSort")}</option>
              <option value="rating">{t("topRated")}</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#0F172A] block mb-1">{t("category")}</label>
            <select
              name="category"
              defaultValue={searchParams.category || ""}
              className="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-slate-50"
            >
              <option value="">{t("allCategoriesOption")}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.slug}>
                  {c.parent_id ? `— ${translateCategory(locale, c.slug, c.name)}` : translateCategory(locale, c.slug, c.name)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#0F172A] block mb-1">{t("priceInSom")}</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                name="minPrice"
                defaultValue={searchParams.minPrice || ""}
                placeholder={t("from")}
                className="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-slate-50"
              />
              <input
                type="number"
                name="maxPrice"
                defaultValue={searchParams.maxPrice || ""}
                placeholder={t("to")}
                className="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-slate-50"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-semibold text-[#0F172A] block mb-1">{t("size")}</label>
              <input
                type="text"
                name="size"
                defaultValue={searchParams.size || ""}
                placeholder={t("sizePlaceholder")}
                className="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-slate-50"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#0F172A] block mb-1">{t("color")}</label>
              <input
                type="text"
                name="color"
                defaultValue={searchParams.color || ""}
                placeholder={t("colorPlaceholder")}
                className="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#0F172A] block mb-1">{t("store")}</label>
            <select
              id="dokonlar"
              name="store"
              defaultValue={searchParams.store || ""}
              className="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-slate-50"
            >
              <option value="">{t("allStores")}</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {brands.length > 0 && (
            <div>
              <label className="text-xs font-semibold text-[#0F172A] block mb-1">{t("brand")}</label>
              <select
                name="brand"
                defaultValue={searchParams.brand || ""}
                className="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-slate-50"
              >
                <option value="">{t("allBrands")}</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2 pt-1 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" name="inStock" value="1" defaultChecked={searchParams.inStock === "1"} />
              <span>{t("inStockOnly")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" name="discount" value="1" defaultChecked={searchParams.discount === "1"} />
              <span>{t("discountOnly")}</span>
            </label>
          </div>

          <button
            type="submit"
            className="w-full h-10 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-bold transition"
          >
            {t("applyFilters")}
          </button>
          </form>
        </MobileFilterSheet>

        <div className="lg:col-span-3 space-y-6">
          {/* Image 7 Category Cards Grid (shown when no specific filter is active) */}
          {!hasActiveFilter && categoryStats.length > 0 && (
            <div className="grid grid-cols-2 gap-3.5">
              {categoryStats.map(({ cat, count, sampleImg }) => (
                <Link
                  key={cat.id}
                  href={`/xaridor/katalog?category=${encodeURIComponent(cat.slug)}`}
                  className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-3.5 flex items-center justify-between gap-2 hover:shadow-md transition min-h-[104px]"
                >
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm font-black text-[#0F172A] leading-tight line-clamp-2">
                      {translateCategory(locale, cat.slug, cat.name)}
                    </h3>
                    <p className="text-[11px] text-slate-400 font-medium">
                      {count} {t("productsCount")}
                    </p>
                  </div>
                  <div className="w-16 h-16 rounded-xl bg-[#F3F5F9] overflow-hidden shrink-0 flex items-center justify-center">
                    {sampleImg ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={sampleImg} alt={cat.name} className="w-full h-full object-cover" />
                    ) : (
                      <ShoppingBag className="w-6 h-6 text-slate-300" />
                    )}
                  </div>
                </Link>
              ))}
            </div>
          )}

          {/* Products Grid */}
          {products.length === 0 ? (
            <div className="p-12 rounded-2xl bg-white border border-slate-200/70 text-center space-y-3">
              {Array.from(filterCloseParams).filter(([key]) => key !== "q").map(([key,value]) =>
          <input key={key} type="hidden" name={key} value={value} />)}
        <Search className="w-10 h-10 text-slate-400 mx-auto opacity-60" />
              <h3 className="text-base font-bold text-[#0F172A]">{t("noMatchingProducts")}</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {t("noMatchingProductsHelp")}
              </p>
              <Link
                href="/xaridor/katalog"
                className="inline-block px-5 py-2.5 rounded-full bg-[#0F172A] text-white text-xs font-semibold"
              >
                {t("resetFilters")}
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {!hasActiveFilter && (
                <h2 className="text-base font-black text-[#0F172A]">{t("allProductsTitle")}</h2>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 sm:gap-5">
                {products.map((p) => (
                  <ProductCard key={p.id} product={p} initialFavorited={favoriteIds.has(p.id)} />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
