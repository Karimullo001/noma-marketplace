"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Heart, Star, Store as StoreIcon, ShoppingBag } from "lucide-react";
import { formatPrice } from "@/lib/utils";
import type { Product } from "@/types/database";

interface ProductCardProps {
  product: Product;
  initialFavorited?: boolean;
}

const SWATCH_COLORS: Record<string, string> = {
  "qora": "#17191f",
  "black": "#17191f",
  "oq": "#ffffff",
  "white": "#ffffff",
  "sariq": "#eabf43",
  "yellow": "#eabf43",
  "qizil": "#c63e48",
  "red": "#c63e48",
  "ko'k": "#426aab",
  "kok": "#426aab",
  "blue": "#426aab",
  "navy": "#17253f",
  "yashil": "#5e8067",
  "green": "#5e8067",
  "kulrang": "#9299a4",
  "gray": "#9299a4",
  "grey": "#9299a4",
  "jigarrang": "#8b6650",
  "brown": "#8b6650",
  "bej": "#c9b99d",
  "beige": "#c9b99d",
};

function getSwatchColor(color: string): string {
  return SWATCH_COLORS[color.trim().toLocaleLowerCase()] || "#cbd5e1";
}

export function ProductCard({ product, initialFavorited = false }: ProductCardProps) {
  const [favorited, setFavorited] = useState(initialFavorited);
  const [favPending, setFavPending] = useState(false);

  const activePrice = product.discount_price ?? product.base_price;
  const hasDiscount = Boolean(product.discount_price && product.discount_price < product.base_price);
  const discountPct = hasDiscount
    ? Math.round(((product.base_price - product.discount_price!) / product.base_price) * 100)
    : 0;

  const inStockVariants = (product.variants || []).filter((variant) => variant.stock_quantity > 0);
  const availableSizes = Array.from(new Set(inStockVariants.map((variant) => variant.size)));
  const availableColors = Array.from(new Map(inStockVariants.map((variant) => [variant.color, { name: variant.color, hex: variant.color_hex }])).values());
  const totalStock = inStockVariants.reduce((sum, variant) => sum + variant.stock_quantity, 0);
  const coverImage = product.images?.[0];
  const productHref = `/xaridor/mahsulot/${product.slug}`;

  const handleToggleFavorite = async (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (favPending) return;

    setFavPending(true);
    try {
      const response = await fetch("/api/xaridor/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: product.id }),
      });
      if (response.status === 401) {
        window.location.href = "/xaridor/kirish";
        return;
      }
      if (response.ok) {
        const data = await response.json();
        setFavorited(Boolean(data.favorited));
      }
    } finally {
      setFavPending(false);
    }
  };

  return (
    <article className="buyer-product-card group flex h-full flex-col">
      <Link href={productHref} className="buyer-product-media relative block aspect-[3/4] w-full overflow-hidden">
        {coverImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverImage}
            alt={product.name}
            loading="lazy"
            className="h-full w-full object-cover group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <ShoppingBag className="h-8 w-8 opacity-40" />
            <span className="text-xs">Rasm mavjud emas</span>
          </div>
        )}

        <div className="absolute left-2 top-2.5 flex flex-col gap-1.5">
          {hasDiscount && <span className="buyer-product-discount">-{discountPct}%</span>}
          {totalStock === 0 && (
            <span className="rounded-full bg-slate-800/90 px-2 py-1 text-[9px] font-bold text-white">Tugagan</span>
          )}
        </div>

        <button
          type="button"
          onClick={handleToggleFavorite}
          disabled={favPending}
          className={`buyer-favorite-button absolute right-2 top-2.5 flex items-center justify-center rounded-full transition ${favorited ? "text-rose-600" : "text-slate-800 hover:text-rose-600"}`}
          aria-label={favorited ? "Sevimlilardan olib tashlash" : "Sevimlilarga qo'shish"}
          aria-pressed={favorited}
        >
          <Heart className={`h-4 w-4 ${favorited ? "fill-rose-600" : ""}`} />
        </button>
      </Link>

      <div className="buyer-product-content flex flex-1 flex-col justify-between">
        <div className="buyer-product-action-row">
          <Link href={productHref} className="buyer-quick-buy">
            <ShoppingBag aria-hidden="true" />
            Tanlash
          </Link>
          <div className="buyer-swatches" aria-label="Mavjud ranglar">
            {availableColors.slice(0, 3).map((color, index) => (
              <span
                key={`${color.name}-${index}`}
                className="buyer-swatch"
                style={{ backgroundColor: color.hex || getSwatchColor(color.name) }}
                title={color.name}
                aria-label={`Rang: ${color.name}`}
              />
            ))}
            {availableColors.length > 3 && (
              <span className="buyer-swatch-more">+{availableColors.length - 3}</span>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="buyer-product-meta">
            <span className="inline-flex min-w-0 items-center gap-1 truncate">
              <StoreIcon className="h-3 w-3 shrink-0" />
              <span className="truncate">{product.store?.name || "Do'kon"}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5">
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
              {Number(product.rating || 0).toFixed(1)}
            </span>
          </div>

          <Link href={productHref}>
            <h3 className="buyer-product-name line-clamp-2">{product.name}</h3>
          </Link>

          {availableSizes.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {availableSizes.slice(0, 4).map((size) => (
                <span
                  key={size}
                  className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-medium text-slate-600"
                >
                  {size}
                </span>
              ))}
              {availableSizes.length > 4 && (
                <span className="text-[9px] text-muted-foreground">+{availableSizes.length - 4}</span>
              )}
            </div>
          )}
        </div>

        <div className="pt-1.5">
          <div className="buyer-product-price">{formatPrice(activePrice)}</div>
          {hasDiscount && <div className="buyer-product-old-price">{formatPrice(product.base_price)}</div>}
        </div>
      </div>
    </article>
  );
}
