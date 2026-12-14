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
}

export function ProductCard({ product, initialFavorited = false }: ProductCardProps) {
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

  const inStockVariants = (product.variants || []).filter((v) => v.active !== false && v.stock_quantity > 0);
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
        body: JSON.stringify({ product_id: product.id, favorited: !favorited }),
      });
      if (res.status === 401) {
        router.push(`/xaridor/kirish?next=${encodeURIComponent(productHref)}`);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setFavorited(Boolean(data.favorited));
        telegramImpact("light");
        router.refresh();
      } else {
        window.alert("Saralanganlar saqlanmadi. Qayta urinib ko‘ring.");
      }
    } catch {
      window.alert("Internet aloqasini tekshirib, qayta urinib ko‘ring.");
    } finally {
      setFavPending(false);
    }
  };

  return (
    <div className="group noma-spatial-card bg-white rounded-2xl border border-slate-200/70 overflow-hidden shadow-sm transition-[border-color,box-shadow] duration-150 flex flex-col h-full">
      <Link
        href={productHref}
        onClick={(event) => {
          telegramImpact("light");
          openProduct(event);
        }}
        style={sharedProductStyle}
        className="noma-spatial-media relative aspect-[3/4] w-full bg-[#ECEEF2] overflow-hidden block"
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

        <button
          type="button"
          onClick={handleToggleFavorite}
          aria-label="Saralanganlarga qo'shish"
          aria-pressed={favorited}
          className="noma-spatial-action noma-favorite-button absolute top-2.5 right-2.5 w-8 h-8 rounded-full shadow-sm flex items-center justify-center text-[#0F172A] hover:bg-white transition-colors"
        >
          <Heart className={`w-4 h-4 ${favorited ? "fill-rose-500 text-rose-500" : ""}`} />
        </button>

        <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0F172A] text-white text-[11px] font-semibold shadow-sm">
          <ShoppingBag className="w-3 h-3" />
          Sotib olish
        </span>
      </Link>

      <div className="p-3 flex-1 flex flex-col justify-between gap-1.5">
        <Link
          href={productHref}
          onClick={openProduct}
          className="text-xs sm:text-sm font-semibold text-[#0F172A] line-clamp-1 hover:underline"
        >
          {product.name}
        </Link>

        <div className="space-y-0.5">
          {hasDiscount && (
            <div className="text-[11px] text-slate-400 line-through">
              {formatPrice(product.base_price)}
            </div>
          )}
          <div className="text-sm font-black text-[#0F172A]">
            {formatPrice(activePrice)}
          </div>
          {product.store?.name && (
            <div className="text-[10px] text-slate-400 truncate">
              {product.store.name}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
