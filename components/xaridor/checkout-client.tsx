"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  AlertCircle,
  MapPin,
  Banknote,
  CreditCard,
  Truck,
  Store as StoreIcon,
  ArrowRight,
  Check,
  Loader2,
  ShoppingBag,
} from "lucide-react";
import { formatPrice } from "@/lib/utils";
import { APP_CONFIG } from "@/lib/config";
import type { Address, CartItem, Profile, Store } from "@/types/database";

interface CreatedOrderSummary {
  id: string;
  order_number: string;
  store_name: string;
  subtotal: number;
}

export function CheckoutClient({
  profile,
  items,
  addresses,
}: {
  profile: Profile;
  items: CartItem[];
  addresses: Address[];
}) {
  const router = useRouter();
  const submissionLock = useRef(false);
  const defaultAddr = addresses.find((a) => a.is_default) || addresses[0];

  const [customerName, setCustomerName] = useState(profile.full_name || "");
  const [customerPhone, setCustomerPhone] = useState(defaultAddr?.phone || profile.phone || "+998");
  const [fulfillmentType, setFulfillmentType] = useState<"delivery" | "pickup">("delivery");
  const [city] = useState(defaultAddr?.city || APP_CONFIG.defaultCity);
  const [address, setAddress] = useState(defaultAddr?.street_address || "");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash_on_delivery" | "card_on_delivery">("cash_on_delivery");
  const [offerAccepted, setOfferAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const [error, setError] = useState<string | null>(null);
  const [createdOrders, setCreatedOrders] = useState<CreatedOrderSummary[] | null>(null);

  const storeMap = new Map<string, { store: Store; items: CartItem[]; subtotal: number }>();
  for (const item of items) {
    const s = item.product.store;
    if (!s) continue;
    const price = item.product.discount_price ?? item.product.base_price;
    if (!storeMap.has(s.id)) {
      storeMap.set(s.id, { store: s, items: [item], subtotal: price * item.quantity });
    } else {
      const g = storeMap.get(s.id)!;
      g.items.push(item);
      g.subtotal += price * item.quantity;
    }
  }
  const groups = Array.from(storeMap.values());
  const grandSubtotal = groups.reduce((s, g) => s + g.subtotal, 0);

  const handleDetectLocation = () => {
    if (!navigator.geolocation) {
      setError("Brauzeringiz joylashuvni aniqlashni qo'llab-quvvatlamaydi.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setCoords({ lat, lng });
        if (!address.trim()) {
          setAddress(`${city} (${lat}, ${lng})`);
        }
        setLocating(false);
      },
      () => {
        setError("Joylashuvga ruxsat berilmadi. Manzilni qo'lda kiriting.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!customerName.trim() || customerName.trim().length < 2) {
      setError("Ism familiyangizni kiriting.");
      return;
    }
    if (!/^\+998\d{9}$/.test(customerPhone.trim())) {
      setError("Telefon raqami +998XXXXXXXXX formatida bo'lishi kerak.");
      return;
    }
    if (fulfillmentType === "delivery" && address.trim().length < 5) {
      setError("Yetkazib berish manzilini to'liq kiriting.");
      return;
    }
    if (!offerAccepted) {
      setError("Buyurtma berish uchun Ommaviy Oferta shartlariga rozilik bildiring.");
      return;
    }

    if (submissionLock.current) return;
    submissionLock.current = true;
    setSubmitting(true);
    try {
      const resolvedAddress =
        fulfillmentType === "pickup"
          ? `Do'kondan olib ketish (Pickup) — ${city}`
          : coords
          ? `${address.trim()} [Xarita: ${coords.lat}, ${coords.lng}]`
          : address.trim();

      const combinedNotes = [
        fulfillmentType === "pickup" ? "Olish: Do'kondan olib ketish" : "Olish: Yetkazib berish",
        notes.trim(),
      ]
        .filter(Boolean)
        .join(" | ");

      const res = await fetch("/api/xaridor/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim(),
          delivery_city: city,
          delivery_address: resolvedAddress,
          delivery_notes: combinedNotes || undefined,
          payment_method: paymentMethod,
          offer_accepted: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Buyurtma rasmiylashtirishda xatolik");
        return;
      }
      setCreatedOrders(data.orders || []);
      router.refresh();
    } catch {
      setError("Server bilan bog'lanishda xatolik.");
    } finally {
      submissionLock.current = false;
      setSubmitting(false);
    }
  };

  if (createdOrders) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200/70 p-8 text-center space-y-5 shadow-sm">
        <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <div className="space-y-1">
          <h2 className="text-xl font-black text-[#0F172A]">Buyurtmalaringiz yuborildi!</h2>
          <p className="text-xs text-slate-500">
            Buyurtmangiz do&apos;konga yuborildi. Sotuvchi tasdiqlaganidan so&apos;ng sizga xabar beriladi.
          </p>
        </div>
        <div className="space-y-2 text-left">
          {createdOrders.map((o) => (
            <div key={o.id} className="p-3 rounded-2xl bg-[#F3F5F9] flex items-center justify-between text-xs">
              <div>
                <div className="font-bold text-[#0F172A]">{o.order_number}</div>
                <div className="text-slate-500">{o.store_name}</div>
              </div>
              <div className="font-black text-[#0F172A]">{formatPrice(o.subtotal)}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
          <Link
            href="/xaridor/buyurtmalar"
            className="px-6 py-3 rounded-2xl bg-[#0F172A] text-white text-xs font-bold"
          >
            Buyurtmalarimni ko&apos;rish
          </Link>
          <Link
            href="/xaridor"
            className="px-6 py-3 rounded-2xl bg-slate-100 text-[#0F172A] text-xs font-bold"
          >
            Asosiy sahifaga
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Image 5 Card 1: Contact info */}
      <div className="bg-white rounded-2xl border border-slate-200/70 p-4 sm:p-5 shadow-sm space-y-3.5">
        <h2 className="text-base font-black text-[#0F172A]">Aloqa ma&apos;lumotlari</h2>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Ism familiya *</label>
          <input
            type="text"
            required
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="Ismingiz"
            className="w-full h-11 rounded-xl bg-[#ECEEF2] px-3.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/15"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Telefon *</label>
          <input
            type="tel"
            required
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="+998901234567"
            className="w-full h-11 rounded-xl bg-[#ECEEF2] px-3.5 text-sm font-mono text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/15"
          />
        </div>
      </div>

      {/* Image 5 Card 2: Fulfillment Method (Delivery / Pickup) */}
      <div className="bg-white rounded-2xl border border-slate-200/70 p-4 sm:p-5 shadow-sm space-y-3.5">
        <h2 className="text-base font-black text-[#0F172A]">Olish usuli</h2>

        <div className="grid grid-cols-2 p-1 rounded-xl bg-[#ECEEF2]">
          <button
            type="button"
            onClick={() => setFulfillmentType("delivery")}
            className={`h-10 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              fulfillmentType === "delivery"
                ? "bg-[#0F172A] text-white shadow-sm"
                : "text-slate-500 hover:text-[#0F172A]"
            }`}
          >
            <Truck className="w-4 h-4" />
            <span>Yetkazib berish</span>
          </button>
          <button
            type="button"
            onClick={() => setFulfillmentType("pickup")}
            className={`h-10 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              fulfillmentType === "pickup"
                ? "bg-[#0F172A] text-white shadow-sm"
                : "text-slate-500 hover:text-[#0F172A]"
            }`}
          >
            <StoreIcon className="w-4 h-4" />
            <span>Olib ketish</span>
          </button>
        </div>

        {fulfillmentType === "delivery" ? (
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-500 block">Manzil *</label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Shahar, ko'cha, uy, mo'ljal"
              className="w-full h-11 rounded-xl bg-[#ECEEF2] px-3.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/15"
            />
            <button
              type="button"
              onClick={handleDetectLocation}
              disabled={locating}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0F172A] pt-1"
            >
              {locating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />}
              <span>{coords ? `Joylashuv aniqlandi (${coords.lat}, ${coords.lng})` : "Xaritadan belgilash (ixtiyoriy)"}</span>
            </button>
          </div>
        ) : (
          <p className="text-xs text-slate-500 bg-[#F3F5F9] p-3 rounded-xl">
            Buyurtmangiz do&apos;konda tayyorlangach olib ketish kodi yuboriladi. Yetkazib berish haqi olinmaydi.
          </p>
        )}
      </div>

      {/* Image 6 Card 3: Payment Method */}
      <div className="bg-white rounded-2xl border border-slate-200/70 p-4 sm:p-5 shadow-sm space-y-3">
        <h2 className="text-base font-black text-[#0F172A]">To&apos;lov usuli</h2>

        <button
          type="button"
          onClick={() => setPaymentMethod("cash_on_delivery")}
          className="w-full h-12 px-3.5 rounded-xl bg-[#ECEEF2] flex items-center justify-between text-sm font-semibold text-[#0F172A]"
        >
          <span className="inline-flex items-center gap-2.5">
            <Banknote className="w-4 h-4 text-[#0F172A]" />
            Naqd pul
          </span>
          <span
            className={`w-5 h-5 rounded-full flex items-center justify-center border ${
              paymentMethod === "cash_on_delivery"
                ? "bg-[#0F172A] border-[#0F172A] text-white"
                : "border-slate-300 bg-white"
            }`}
          >
            {paymentMethod === "cash_on_delivery" && <Check className="w-3 h-3" />}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setPaymentMethod("card_on_delivery")}
          className="w-full h-12 px-3.5 rounded-xl bg-[#ECEEF2] flex items-center justify-between text-sm font-semibold text-[#0F172A]"
        >
          <span className="inline-flex items-center gap-2.5">
            <CreditCard className="w-4 h-4 text-[#0F172A]" />
            Karta orqali
          </span>
          <span
            className={`w-5 h-5 rounded-full flex items-center justify-center border ${
              paymentMethod === "card_on_delivery"
                ? "bg-[#0F172A] border-[#0F172A] text-white"
                : "border-slate-300 bg-white"
            }`}
          >
            {paymentMethod === "card_on_delivery" && <Check className="w-3 h-3" />}
          </span>
        </button>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">Izoh (ixtiyoriy)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Kuryer uchun izoh..."
            className="w-full h-11 rounded-xl bg-[#ECEEF2] px-3.5 text-sm text-[#0F172A] focus:outline-none"
          />
        </div>

        <label className="flex items-start gap-2.5 pt-1 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={offerAccepted}
            onChange={(e) => setOfferAccepted(e.target.checked)}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <strong>Ommaviy Oferta</strong> shartlariga roziman: buyurtmani sababsiz qabul qilmasam, yetkazib berish xarajatini qoplash majburiyatini olaman.
          </span>
        </label>
      </div>

      {/* Image 6 Card 4: Order Summary */}
      <div className="bg-white rounded-2xl border border-slate-200/70 p-4 sm:p-5 shadow-sm space-y-3">
        <h2 className="text-base font-black text-[#0F172A]">Buyurtma</h2>

        <div className="space-y-2.5">
          {items.map((item) => {
            const unitPrice = item.product.discount_price ?? item.product.base_price;
            const img = item.product.images?.[0];
            return (
              <div key={item.id} className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-[#ECEEF2] overflow-hidden shrink-0 flex items-center justify-center">
                  {img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img} alt={item.product.name} className="w-full h-full object-cover" />
                  ) : (
                    <ShoppingBag className="w-4 h-4 text-slate-300" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-[#0F172A] truncate">{item.product.name}</p>
                  <p className="text-[11px] text-slate-400">
                    {item.variant.size} · {item.quantity}x
                  </p>
                </div>
                <span className="text-xs font-bold text-[#0F172A] shrink-0">
                  {formatPrice(unitPrice * item.quantity)}
                </span>
              </div>
            );
          })}
        </div>

        <div className="border-t border-slate-100 pt-3 space-y-1.5 text-sm">
          <div className="flex items-center justify-between text-slate-500">
            <span>Tovarlar</span>
            <span className="font-semibold text-[#0F172A]">{formatPrice(grandSubtotal)}</span>
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-base font-black text-[#0F172A]">Jami</span>
            <span className="text-lg font-black text-[#0F172A]">{formatPrice(grandSubtotal)}</span>
          </div>
        </div>
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full h-12 rounded-2xl bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition"
      >
        {submitting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Yuborilmoqda...</span>
          </>
        ) : (
          <>
            <span>Buyurtma berish</span>
            <ArrowRight className="w-4 h-4" />
          </>
        )}
      </button>
    </form>
  );
}
