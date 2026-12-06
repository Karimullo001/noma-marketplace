"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Minus, Plus, ShoppingBag, Trash2, ArrowRight, AlertCircle } from "lucide-react";
import { formatPrice } from "@/lib/utils";
import { cartLineHasStock } from "@/lib/commerce/cart-readiness";
import type { CartItem } from "@/types/database";

export type BuyerCartItem = Omit<CartItem, "product" | "variant"> & {
  product: CartItem["product"] | null;
  variant: CartItem["variant"] | null;
};

export function SavatClient({ initialItems }: { initialItems: BuyerCartItem[] }) {
  const router = useRouter();
  const [items, setItems] = useState<BuyerCartItem[]>(initialItems);
  const [error, setError] = useState<string | null>(null);
  const pendingItems = useRef(new Set<string>());
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());

  const updateQty = async (itemId: string, quantity: number) => {
    if (pendingItems.current.has(itemId)) return;
    pendingItems.current.add(itemId);
    setBusyIds(new Set(pendingItems.current));
    setError(null);

    try {
      const res = await fetch("/api/xaridor/cart", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_id: itemId, quantity }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error || "Savatni yangilab bo'lmadi. Qayta urinib ko'ring.");
        return;
      }

      if (quantity === 0) {
        setItems((prev) => prev.filter((item) => item.id !== itemId));
      } else {
        setItems((prev) =>
          prev.map((item) => (item.id === itemId ? { ...item, quantity } : item))
        );
      }
      router.refresh();
    } catch {
      setError("Internet bilan bog'liq xatolik. Qayta urinib ko'ring.");
    } finally {
      pendingItems.current.delete(itemId);
      setBusyIds(new Set(pendingItems.current));
    }
  };

  if (items.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200/70 p-10 text-center space-y-4 shadow-sm">
        <ShoppingBag className="w-12 h-12 text-slate-300 mx-auto" />
        <div className="space-y-1">
          <h2 className="text-base font-black text-[#0F172A]">Savatingiz bo&apos;sh</h2>
          <p className="text-xs text-slate-500 max-w-xs mx-auto">
            Katalogdan o&apos;zingizga yoqqan kiyimlarni tanlab savatga qo&apos;shing.
          </p>
        </div>
        <Link
          href="/xaridor/katalog"
          className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#0F172A] text-white text-xs font-bold"
        >
          Katalogga o&apos;tish <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  const hasUnavailableItems = items.some((item) => !item.product || !cartLineHasStock(item.variant, item.quantity));
  let totalBase = 0;
  let totalFinal = 0;

  for (const item of items) {
    if (!item.product || !item.variant) continue;
    totalBase += item.product.base_price * item.quantity;
    totalFinal += (item.product.discount_price ?? item.product.base_price) * item.quantity;
  }

  const totalDiscount = Math.max(0, totalBase - totalFinal);

  return (
    <div className="space-y-4">
      {error && (
        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {hasUnavailableItems && (
        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Savatingizdagi ayrim mahsulotlar mavjud emas yoki ombordagi miqdor kamaygan.
            Miqdorni kamaytiring yoki mahsulotni olib tashlang.
          </span>
        </div>
      )}

      <div className="space-y-3">
        {items.map((item) => {
          const product = item.product;
          const variant = item.variant;
          const unitPrice = product
            ? product.discount_price ?? product.base_price
            : 0;
          const img = product?.images?.[0];

          return (
            <div
              key={item.id}
              className="bg-white rounded-2xl border border-slate-200/70 p-3.5 shadow-sm flex items-center gap-3.5"
            >
              {product ? (
                <Link
                  href={`/xaridor/mahsulot/${product.slug}`}
                  className="w-20 h-20 rounded-xl bg-[#ECEEF2] overflow-hidden shrink-0"
                >
                  {img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img} alt={product.name} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-300">
                      <ShoppingBag className="w-6 h-6" />
                    </div>
                  )}
                </Link>
              ) : (
                <div className="w-20 h-20 rounded-xl bg-[#ECEEF2] overflow-hidden shrink-0 flex items-center justify-center text-slate-300">
                  <ShoppingBag className="w-6 h-6" />
                </div>
              )}

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  {product ? (
                    <Link
                      href={`/xaridor/mahsulot/${product.slug}`}
                      className="text-sm font-bold text-[#0F172A] truncate hover:underline"
                    >
                      {product.name}
                    </Link>
                  ) : (
                    <span className="text-sm font-bold text-[#0F172A]">
                      Mahsulot hozir mavjud emas
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={busyIds.has(item.id)}
                    onClick={() => updateQty(item.id, 0)}
                    aria-label="Savatdan olib tashlash"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {variant ? (
                  <p className="text-xs text-slate-400">
                    {variant.size} · {variant.color}
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">
                    Bu mahsulot yoki tanlangan varianti katalogda tasdiqlanmagan yoki mavjud emas.
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-1">
                  {product && variant ? (
                    <>
                      <span className="text-sm font-black text-[#0F172A]">
                        {formatPrice(unitPrice * item.quantity)}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyIds.has(item.id)}
                          onClick={() => updateQty(item.id, item.quantity - 1)}
                          aria-label="Kamaytirish"
                          aria-busy={busyIds.has(item.id) || undefined}
                          className="w-11 h-11 shrink-0 rounded-full bg-slate-100 text-[#0F172A] flex items-center justify-center hover:bg-slate-200 transition disabled:opacity-40"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xs font-bold text-[#0F172A] w-4 text-center">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={busyIds.has(item.id) || item.quantity >= variant.stock_quantity}
                          onClick={() => updateQty(item.id, item.quantity + 1)}
                          aria-label="Ko&apos;paytirish"
                          aria-busy={busyIds.has(item.id) || undefined}
                          className="w-11 h-11 shrink-0 rounded-full bg-[#0F172A] text-white flex items-center justify-center hover:bg-[#1E293B] disabled:opacity-40 transition"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  ) : (
                    <span className="text-xs text-slate-500">Miqdor: {item.quantity}</span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {!hasUnavailableItems && (
        <>
          <div className="bg-white rounded-2xl border border-slate-200/70 p-4 shadow-sm space-y-2.5 text-sm">
            <div className="flex items-center justify-between text-slate-600">
              <span>Tovarlar</span>
              <span className="font-semibold text-[#0F172A]">{formatPrice(totalBase)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>Chegirma</span>
              <span className="font-semibold text-[#0F172A]">{formatPrice(totalDiscount)}</span>
            </div>
            <div className="border-t border-slate-100 pt-2.5 flex items-center justify-between">
              <span className="text-base font-black text-[#0F172A]">Jami</span>
              <span className="text-lg font-black text-[#0F172A]">{formatPrice(totalFinal)}</span>
            </div>
          </div>

          <Link
            href="/xaridor/buyurtma"
            className="w-full h-12 rounded-2xl bg-[#0F172A] hover:bg-[#1E293B] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition focus-visible:ring-2 focus-visible:ring-violet-600"
          >
            <span>Buyurtma berish</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </>
      )}
    </div>
  );
}
