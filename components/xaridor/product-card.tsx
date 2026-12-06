"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Heart, ShoppingBag } from "lucide-react";
import { formatPrice } from "@/lib/utils";
import type { Product } from "@/types/database";
import { telegramImpact } from "@/lib/telegram/haptics";

interface ProductCardProps {
  product: Product;
  initialFavorited?: boolean;
  variant?: "default" | "storefront";
}

export function ProductCard({ product, initialFavorited = false, variant = "default" }: ProductCardProps) {
  const isStorefront = variant === "storefront";
  const router = useRouter();
  const [favorited, setFavorited] = useState(initialFavorited);
  const [favPending, setFavPending] = useState(false);

  const activePrice = product.discount_price ?? product.base_price;
  const hasDiscount = Boolean(
    product.discount_price && product.discount_price < product.base_price
  );
  const discountPct = hasDiscount
    ? Math.round(((product.base_price - product.discount_price!) / product.base_price) * 100)
    : 0;

  const inStockVariants = (product.variants || []).filter((v) => v.stock_quantity > 0);
  const totalStock = inStockVariants.reduce((sum, v) => sum + v.stock_quantity, 0);
  const coverImage = product.images?.[0];
  const productHref = `/xaridor/mahsulot/${product.slug}`;
  const sharedProductStyle = { viewTransitionName: `noma-product-${product.id}` } as React.CSSProperties;

  const openProduct = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const transitionDocument = document as Document & {
      startViewTransition?: (update: () => void) => unknown;
    };
    if (!transitionDocument.startViewTransition) return;
    event.preventDefault();
    transitionDocument.startViewTransition(() => router.push(productHref));
  };

  const handleToggleFavorite = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (favPending) return;
    setFavPending(true);
    try {
      const res = await fetch("/api/xaridor/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: product.id }),
      });
      if (res.status === 401) {
        window.location.href = "/xaridor/kirish";
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setFavorited(Boolean(data.favorited));
        telegramImpact("light");
      }
    } finally {
      setFavPending(false);
    }
  };

  const favoriteButton = (
    <button
      type="button"
      onClick={handleToggleFavorite}
      aria-label="Saralanganlarga qo'shish"
      aria-pressed={favorited}
      className={isStorefront
        ? "absolute right-1 top-1 z-10 flex h-11 w-11 items-center justify-center rounded-full text-[#201E1A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#395748]"
        : "noma-spatial-action noma-favorite-button absolute top-2.5 right-2.5 w-8 h-8 rounded-full shadow-sm flex items-center justify-center text-[#0F172A] hover:bg-white transition-colors"}
    >
      <span className={isStorefront ? "grid h-8 w-8 place-items-center rounded-full bg-white shadow-sm" : "contents"}>
        <Heart aria-hidden="true" className={`h-4 w-4 ${favorited ? "fill-rose-500 text-rose-500" : ""}`} />
      </span>
    </button>
  );

  return (
    <div className={isStorefront
      ? "group relative flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E3DED5] bg-white"
      : "group noma-spatial-card bg-white rounded-2xl border border-slate-200/70 overflow-hidden shadow-sm transition-[border-color,box-shadow] duration-150 flex flex-col h-full"}>
      <Link
        href={productHref}
        onClick={(event) => {
          telegramImpact("light");
          openProduct(event);
        }}
        style={sharedProductStyle}
        className={isStorefront
          ? "relative block aspect-[2/3] w-full overflow-hidden bg-[#ECE8E1] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#395748]"
          : "noma-spatial-media relative aspect-[3/4] w-full bg-[#ECEEF2] overflow-hidden block"}
      >
        {coverImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverImage}
            alt={product.name}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-2">
            <ShoppingBag className="w-7 h-7 opacity-40" />
            <span className="text-[11px]">Rasm yo&apos;q</span>
          </div>
        )}

        <div className="absolute top-2.5 left-2.5 flex flex-col gap-1">
          {hasDiscount && (
            <span className="bg-[#0F172A] text-white text-[11px] font-bold px-2.5 py-0.5 rounded-full shadow-sm">
              -{discountPct}%
            </span>
          )}
          {totalStock === 0 && (
            <span className="bg-slate-900/80 text-white text-[10px] font-semibold px-2 py-0.5 rounded-full">
              Tugagan
            </span>
          )}
        </div>

        {!isStorefront && favoriteButton}

        {!isStorefront && <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0F172A] text-white text-[11px] font-semibold shadow-sm">
          <ShoppingBag className="w-3 h-3" />
          Sotib olish
        </span>}
      </Link>
      {isStorefront && favoriteButton}

      <div className={isStorefront
        ? "flex flex-1 flex-col justify-between gap-1 px-2.5 pb-3 pt-2.5 sm:px-3"
        : "p-3 flex-1 flex flex-col justify-between gap-1.5"}>
        <Link
          href={productHref}
          onClick={openProduct}
          className={isStorefront
            ? "line-clamp-2 break-words text-sm font-medium leading-snug text-[#201E1A] hover:underline"
            : "text-xs sm:text-sm font-semibold text-[#0F172A] line-clamp-1 hover:underline"}
        >
          {product.name}
        </Link>

        <div className="space-y-0.5">
          {hasDiscount && (
            <div className="text-[11px] text-slate-400 line-through">
              {formatPrice(product.base_price)}
            </div>
          )}
          <div className={isStorefront ? "break-words text-[15px] font-bold leading-tight text-[#29483A]" : "text-sm font-black text-[#0F172A]"}>
            {formatPrice(activePrice)}
          </div>
          {product.store?.name && (
            <div className={isStorefront ? "truncate text-xs text-slate-600" : "text-[10px] text-slate-400 truncate"}>
              {product.store.name}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
