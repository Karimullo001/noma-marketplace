import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Baby, Dumbbell, Footprints, Search, Shirt, ShoppingBag, Store, Tag } from "lucide-react";
import { NomaLogoMark } from "@/components/shared/noma-logo";
import { isNomaDemo } from "@/lib/demo/preview-env";
import { CATEGORIES, DEMO_PRODUCTS, DEMO_STORES, filterDemoProducts, TONES, type DemoProduct } from "@/lib/demo/catalog";

export const dynamic = "force-dynamic";

const ROOT = "/xaridor/demo";
const LIMIT = 24;
type Params = Record<string, string | string[] | undefined>;
const numberUZ = new Intl.NumberFormat("uz-UZ");
const icons = [Shirt, Shirt, Footprints, ShoppingBag, Baby, Dumbbell];
const field = "h-11 rounded-xl border border-[#d9d2cb] bg-white px-3 text-sm text-[#241d27] focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700";
const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#251d29] px-4 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700";
const tab = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 text-sm font-semibold";

function from(p: Params, key: string) {
  const v = p[key];
  return typeof v === "string" ? v.trim().slice(0, 120) : "";
}

function href(params: Record<string, string | number | undefined> = {}) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== "" && value !== undefined) q.set(key, String(value));
  return q.size ? ROOT + "?" + q.toString() : ROOT;
}

function Artwork({ item }: { item: DemoProduct }) {
  const tone = TONES[item.tone];
  const Icon = icons[CATEGORIES.findIndex((c) => c.id === item.category)] ?? Tag;
  return (
    <div aria-hidden="true" className="relative grid aspect-[5/4] place-items-center overflow-hidden rounded-xl"
      style={{ background: "radial-gradient(ellipse at 28% 24%, " + tone.light + " 12%, " + tone.shade + " 125%)", color: tone.ink }}>
      <span className="absolute inset-[10%] rounded-[30%] border border-white/45" />
      <Icon className="relative h-[42%] w-[42%]" strokeWidth={1.25} />
      <span className="absolute bottom-2.5 right-3 text-[10px] font-semibold tracking-widest">{item.code}</span>
    </div>
  );
}

export default function DemoCatalogPage({ searchParams }: { searchParams: Params }) {
  if (!isNomaDemo()) notFound();

  const query = from(searchParams, "q");
  const category = from(searchParams, "category");
  const shop = from(searchParams, "shop");
  const sort = from(searchParams, "sort");
  const selectedProduct = from(searchParams, "product");
  const storeView = from(searchParams, "view") === "stores";
  const filteredProducts = filterDemoProducts({ query, category, shop, sort });
  const stores = DEMO_STORES.filter((s) => s.name.toLowerCase().includes(query.toLowerCase()));
  const item = selectedProduct ? DEMO_PRODUCTS.find((p) => p.id === selectedProduct) : undefined;
  const activeStore = DEMO_STORES.find((s) => s.id === shop);
  const total = storeView ? stores.length : filteredProducts.length;
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));
  const page = Math.min(totalPages, Math.max(1, Number.parseInt(from(searchParams, "page"), 10) || 1));
  const begin = (page - 1) * LIMIT;
  const filters = { q: query, category, shop, sort, view: storeView ? "stores" : undefined };
  const returnHref = href({ ...filters, page });

  if (selectedProduct && !item) notFound();

  return (
    <div className="min-h-screen bg-[#f8f5ef] text-[#241d27]">
      <main className="mx-auto max-w-7xl space-y-5 px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] pt-4 sm:px-8 lg:pb-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={ROOT} className="inline-flex min-h-11 items-center gap-2.5 font-extrabold tracking-widest"><NomaLogoMark size={34} />NOMA</Link>
          <span className="rounded-full bg-violet-100 px-3 py-1.5 text-[11px] font-bold tracking-wide text-violet-950">FAQAT PREVIEW</span>
        </div>
        {item ? (
          <section className="grid gap-5 rounded-[26px] border border-[#e6ddd2] bg-white p-4 sm:grid-cols-2 sm:p-6">
            <div>
              <Link href={returnHref} className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold"><ArrowLeft className="h-4 w-4" /> Katalogga qaytish</Link>
              <Artwork item={item} />
            </div>
            <div className="self-center">
              <p className="text-xs font-bold uppercase tracking-widest text-violet-800">Sun’iy mahsulot · {item.code}</p>
              <h1 className="mt-2 font-serif text-4xl">{item.name}</h1>
              <p className="mt-4 text-2xl font-bold">{numberUZ.format(item.price)} so‘m</p>
              <dl className="my-4 space-y-2 text-sm text-[#514456]">
                <div><dt className="inline font-semibold">Rang: </dt><dd className="inline">{TONES[item.tone].name}</dd></div>
                <div><dt className="inline font-semibold">Sinov qoldig‘i: </dt><dd className="inline">{item.stock} dona</dd></div>
              </dl>
              <Link href={href({ shop: item.shop.id })} className={action}>{item.shop.name}<ArrowRight className="h-4 w-4" /></Link>
              <p className="mt-4 text-sm text-[#514456]">Bu namuna mahsulot. Buyurtma va to‘lov yoqilmagan.</p>
            </div>
          </section>
        ) : (
          <>
            <section className="rounded-[28px] bg-[#26202d] p-5 text-[#fff6eb] sm:p-8" aria-label="Demo katalog">
              <p className="text-[11px] font-bold tracking-[.25em] text-[#dbc6f4]">NOMA / SINOV KATALOGI</p>
              <h1 className="mb-3 mt-2 font-serif text-4xl sm:text-5xl">Namangan modasi</h1>
              <p className="text-sm text-[#eee1ec]">Katalog va qidiruvni sinab ko‘ring. Mahsulotlar ham, do‘konlar ham sun’iy.</p>
              <dl className="mt-5 flex flex-wrap gap-6 text-sm">
                <div><dd className="text-xl font-bold" data-testid="demo-product-count">{numberUZ.format(DEMO_PRODUCTS.length)}</dd><dt>Demo mahsulot</dt></div>
                <div><dd className="text-xl font-bold" data-testid="demo-store-count">{DEMO_STORES.length}</dd><dt>Demo do‘kon</dt></div>
              </dl>
            </section>
            <div className="flex gap-2">
              <Link href={ROOT} aria-current={!storeView ? "page" : undefined} className={tab + (!storeView ? " border-[#251d29] bg-[#251d29] text-white" : " border-[#d9d2cb] bg-white")}>Mahsulotlar</Link>
              <Link href={href({ view: "stores" })} aria-current={storeView ? "page" : undefined} className={tab + (storeView ? " border-[#251d29] bg-[#251d29] text-white" : " border-[#d9d2cb] bg-white")}>Do‘konlar</Link>
            </div>
            <form action={ROOT} method="GET" className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:flex sm:flex-wrap">
              {storeView && <input type="hidden" name="view" value="stores" />}
              {!storeView && shop && <input type="hidden" name="shop" value={shop} />}
              <input name="q" defaultValue={query} aria-label="Qidirish" placeholder={storeView ? "Do‘kon nomi…" : "Mahsulot, rang yoki do‘kon…"} className={field + " min-w-0 sm:min-w-48 sm:flex-1"} />
              {!storeView && (<>
                <select name="category" defaultValue={category} aria-label="Kategoriya" className={field + " col-start-1 row-start-2 sm:row-auto"}>
                  <option value="">Barcha kategoriyalar</option>
                  {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
                <select name="sort" defaultValue={sort} aria-label="Saralash" className={field + " col-start-2 row-start-2 sm:row-auto"}>
                  <option value="">Tartib</option><option value="price-asc">Arzonroq</option><option value="price-desc">Qimmatroq</option>
                </select>
              </>)}
              <button type="submit" className={action + " col-start-2 row-start-1 sm:row-auto"}><Search className="h-4 w-4" /> Qidirish</button>
            </form>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <h2 className="font-bold">{activeStore && !storeView ? activeStore.name + " · " : ""}<span data-testid="demo-results">{numberUZ.format(total)} {storeView ? "do‘kon" : "mahsulot"}</span></h2>
              {Boolean(query || category || shop || sort) && <Link className="inline-flex min-h-11 items-center font-semibold text-violet-900 underline" href={href({ view: storeView ? "stores" : undefined })}>Tozalash</Link>}
            </div>
            {total === 0 ? <p className="rounded-2xl border bg-white p-6 text-sm">Mos natija topilmadi.</p> : (
              <ul className={storeView ? "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" : "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"}>
                {storeView ? stores.slice(begin, begin + LIMIT).map((s) => (
                  <li key={s.id} data-testid="demo-store"><Link href={href({ shop: s.id })} className="block h-full rounded-2xl border border-[#e6ddd2] bg-white p-3 hover:border-violet-400">
                    <Store className="mb-3 h-7 w-7 text-violet-800" aria-hidden="true" /><span className="block font-bold">{s.name}</span>
                    <span className="text-xs text-[#514456]">10 ta demo mahsulot</span>
                  </Link></li>
                )) : filteredProducts.slice(begin, begin + LIMIT).map((p) => (
                  <li key={p.id} data-testid="demo-product"><Link href={href({ ...filters, page, product: p.id })} className="block h-full rounded-2xl border border-[#e6ddd2] bg-white p-2 hover:border-violet-400">
                    <Artwork item={p} />
                    <div className="px-1.5 py-2">
                      <p className="truncate text-[11px] font-medium text-[#604e62]">{p.shop.name}</p>
                      <h3 className="mt-0.5 text-sm font-bold">{p.name}</h3>
                      <p className="mt-1 text-sm font-semibold">{numberUZ.format(p.price)} so‘m</p>
                    </div>
                  </Link></li>
                ))}
              </ul>
            )}
            {totalPages > 1 && (
              <nav aria-label="Katalog sahifalari" className="grid grid-cols-[1fr_auto_1fr] items-center justify-between gap-3 rounded-2xl border border-[#e6ddd2] bg-white p-3 text-sm">
                {page > 1 ? <Link href={href({ ...filters, page: page - 1 })} aria-label="Oldingi sahifa" className={action}><ArrowLeft className="h-4 w-4" /> Oldingi</Link> : <span />}
                <span data-testid="demo-page">{page} / {totalPages}</span>
                {page < totalPages ? <Link href={href({ ...filters, page: page + 1 })} aria-label="Keyingi sahifa" className={action}>Keyingi <ArrowRight className="h-4 w-4" /></Link> : <span />}
              </nav>
            )}
          </>
        )}
      </main>
      <nav aria-label="Demo menyu" className="noma-glass-bottom-nav noma-buyer-liquid-glass bottom-0 inset-x-0 z-40 flex items-stretch justify-center gap-4 rounded-t-3xl px-4 pt-2 md:hidden">
        <Link href={ROOT} className="flex min-h-12 min-w-24 touch-manipulation flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold" aria-current={!storeView ? "page" : undefined}><ShoppingBag className="h-5 w-5" aria-hidden="true" />Katalog</Link>
        <Link href={href({ view: "stores" })} className="flex min-h-12 min-w-24 touch-manipulation flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold" aria-current={storeView ? "page" : undefined}><Store className="h-5 w-5" aria-hidden="true" />Do‘konlar</Link>
      </nav>
    </div>
  );
}
