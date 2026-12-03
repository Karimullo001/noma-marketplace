"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Minus, Plus, ShoppingBag, Trash2, ArrowRight, AlertCircle } from "lucide-react";
import { formatPrice } from "@/lib/utils";
import type { CartItem } from "@/types/database";

export function SavatClient({ initialItems }: { initialItems: CartItem[] }) {
  const router = useRouter();
  const [items, setItems] = useState<CartItem[]>(initialItems);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const updateQty = async (itemId: string, quantity: number) => {
    setBusyId(itemId);
    setError(null);
    try {
      const res = await fetch("/api/xaridor/cart", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_id: itemId, quantity }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Miqdorni yangilab bo'lmadi");
        return;
      }
      if (quantity === 0) {
        setItems((prev) => prev.filter((i) => i.id !== itemId));
      } else {
        setItems((prev) => prev.map((i) => (i.id === itemId ? { ...i, quantity } : i)));
      }
      router.refresh();
    } finally {
      setBusyId(null);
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

  let totalBase = 0;
  let totalFinal = 0;
  for (const item of items) {
    const base = item.product.base_price * item.quantity;
    const active = (item.product.discount_price ?? item.product.base_price) * item.quantity;
    totalBase += base;
    totalFinal += active;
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

      {/* Image 4 Item Cards */}
      <div className="space-y-3">
        {items.map((item) => {
          const unitPrice = item.product.discount_price ?? item.product.base_price;
          const img = item.product.images?.[0];
          return (
            <div
              key={item.id}
              className="bg-white rounded-2xl border border-slate-200/70 p-3.5 shadow-sm flex items-center gap-3.5"
            >
              <Link
                href={`/xaridor/mahsulot/${item.product.slug}`}
                className="w-20 h-20 rounded-xl bg-[#ECEEF2] overflow-hidden shrink-0"
              >
                {img ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={img} alt={item.product.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-300">
                    <ShoppingBag className="w-6 h-6" />
                  </div>
                )}
              </Link>

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/xaridor/mahsulot/${item.product.slug}`}
                    className="text-sm font-bold text-[#0F172A] truncate hover:underline"
                  >
                    {item.product.name}
                  </Link>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => updateQty(item.id, 0)}
                    aria-label="O'chirish"
                    className="text-slate-400 hover:text-rose-600 p-1 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-xs text-slate-400">
                  {item.variant.size} · {item.variant.color}
                </p>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-sm font-black text-[#0F172A]">
                    {formatPrice(unitPrice * item.quantity)}
                  </span>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => updateQty(item.id, item.quantity - 1)}
                      aria-label="Kamaytirish"
                      className="w-7 h-7 rounded-full bg-slate-100 text-[#0F172A] flex items-center justify-center hover:bg-slate-200 transition"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-bold text-[#0F172A] w-4 text-center">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busyId === item.id || item.quantity >= item.variant.stock_quantity}
                      onClick={() => updateQty(item.id, item.quantity + 1)}
                      aria-label="Ko'paytirish"
                      className="w-7 h-7 rounded-full bg-[#0F172A] text-white flex items-center justify-center hover:bg-[#1E293B] disabled:opacity-40 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Image 4 Summary Card */}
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

      {/* Image 4 Full-Width Checkout CTA */}
      <Link
        href="/xaridor/buyurtma"
        className="w-full h-12 rounded-2xl bg-[#0F172A] hover:bg-[#1E293B] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition active:scale-[0.99]"
      >
        <span>Buyurtma berish</span>
        <ArrowRight className="w-4 h-4" />
      </Link>
    </div>
  );
}
