"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  AlertCircle,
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
import { LocationPicker, type SelectedLocation } from "@/components/shared/location-picker";
import type { Address, CartItem, Profile, Store } from "@/types/database";
import { calculateSpecialistCouponDiscount } from "@/lib/ai/look-validator";
import { useLocale } from "@/components/shared/locale-provider";

interface CreatedOrderSummary {
  id: string;
  order_number: string;
  store_name: string;
  subtotal: number;
  total_amount?: number;
  specialist_discount?: number;
}

export function CheckoutClient({
  profile,
  items,
  addresses,
  cardPaymentAvailable = false,
  specialistDiscountAvailable = false,
}: {
  profile: Profile;
  items: CartItem[];
  addresses: Address[];
  cardPaymentAvailable?: boolean;
  specialistDiscountAvailable?: boolean;
}) {
  const { t } = useLocale();
  const defaultAddr = addresses.find((a) => a.is_default) || addresses[0];

  const [customerName, setCustomerName] = useState(profile.full_name || "");
  const [customerPhone, setCustomerPhone] = useState(defaultAddr?.phone || profile.phone || "+998");
  const deliveryAllowed = cardPaymentAvailable && items.every(item => item.product.store?.delivery_mode !== "pickup_only");
  const pickupAllowed = items.every(item => item.product.store?.delivery_mode !== "delivery");
  const [fulfillmentType, setFulfillmentType] = useState<"delivery" | "pickup">(deliveryAllowed ? "delivery" : "pickup");
  const [city] = useState(defaultAddr?.city || APP_CONFIG.defaultCity);
  const [coords, setCoords] = useState<SelectedLocation | null>(
    defaultAddr?.latitude != null && defaultAddr.longitude != null
      ? { latitude: defaultAddr.latitude, longitude: defaultAddr.longitude }
      : null
  );
  const [notes, setNotes] = useState("");
  const [pickupPayment, setPickupPayment] = useState<"cash_on_delivery" | "card_on_delivery">("cash_on_delivery");
  const paymentMethod = fulfillmentType === "delivery" ? "card_on_delivery" : pickupPayment;
  const [offerAccepted, setOfferAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const checkoutRequestRef = useRef(false);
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
  const specialistDiscount = specialistDiscountAvailable
    ? calculateSpecialistCouponDiscount(Math.max(0, ...groups.map((group) => group.subtotal)), true)
    : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checkoutRequestRef.current) return;
    setError(null);

    if (!(fulfillmentType === "delivery" ? deliveryAllowed : pickupAllowed)) {
      setError("Do‘konlarning yetkazish usullari mos kelmadi. Alohida buyurtma bering.");
      return;
    }
    if (!customerName.trim() || customerName.trim().length < 2) {
      setError("Ism familiyangizni kiriting.");
      return;
    }
    if (!/^\+998\d{9}$/.test(customerPhone.trim())) {
      setError("Telefon raqami +998XXXXXXXXX formatida bo'lishi kerak.");
      return;
    }
    if (fulfillmentType === "delivery" && !coords) {
      setError("Yetkazib berish joyini xaritadan belgilang.");
      return;
    }
    if (!offerAccepted) {
      setError("Buyurtma berish uchun Ommaviy Oferta shartlariga rozilik bildiring.");
      return;
    }

    checkoutRequestRef.current = true;
    setSubmitting(true);
    try {
      const resolvedAddress =
        fulfillmentType === "pickup"
          ? `Do'kondan olib ketish (Pickup) — ${city}`
          : `Xaritada belgilangan joy (${coords!.latitude.toFixed(6)}, ${coords!.longitude.toFixed(6)})`;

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
          delivery_notes: notes.trim() || undefined,
          payment_method: paymentMethod,
          fulfillment_type: fulfillmentType,
          latitude: fulfillmentType === "delivery" ? coords?.latitude : undefined,
          longitude: fulfillmentType === "delivery" ? coords?.longitude : undefined,
          offer_accepted: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Buyurtma rasmiylashtirishda xatolik");
        return;
      }
      setCreatedOrders(data.orders || []);
      window.dispatchEvent(new Event("noma:checked-out"));
    } catch {
      setError("Server bilan bog'lanishda xatolik.");
    } finally {
      checkoutRequestRef.current = false;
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
          <h2 className="text-xl font-black text-[#0F172A]">{t("checkoutSuccess")}</h2>
          <p className="text-xs text-slate-500">
            {paymentMethod === "card_on_delivery"
              ? "Sotuvchi qabul qilgach, «Buyurtmalarim»dan uning kartasiga o‘tkazing. Har bir do‘kon uchun summa alohida ko‘rsatiladi."
              : "Buyurtmangiz do‘konga yuborildi. Sotuvchi tasdiqlaganidan so‘ng sizga xabar beriladi."}
          </p>
        </div>
        <div className="space-y-2 text-left">
          {createdOrders.map((o) => (
            <div key={o.id} className="p-3 rounded-2xl bg-[#F3F5F9] flex items-center justify-between text-xs">
              <div>
                <div className="font-bold text-[#0F172A]">{o.order_number}</div>
                <div className="text-slate-500">{o.store_name}</div>
              </div>
              <div className="font-black text-[#0F172A]">{formatPrice(o.total_amount ?? o.subtotal)}</div>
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
        <h2 className="text-base font-black text-[#0F172A]">{t("checkoutContact")}</h2>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">{t("profileFullName")} *</label>
          <input
            type="text"
            maxLength={100}
            required
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder={t("profileFullName")}
            className="w-full h-11 rounded-xl bg-[#ECEEF2] px-3.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/15"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">{t("profilePhone")} *</label>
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
        <h2 className="text-base font-black text-[#0F172A]">{t("fulfillment")}</h2>

        <div className="grid grid-cols-2 p-1 rounded-xl bg-[#ECEEF2]">
          <button
            type="button"
            disabled={!deliveryAllowed}
            onClick={() => setFulfillmentType("delivery")}
            className={`h-10 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              fulfillmentType === "delivery"
                ? "bg-[#0F172A] text-white shadow-sm"
                : "text-slate-500 hover:text-[#0F172A]"
            }`}
          >
            <Truck className="w-4 h-4" />
            <span>{t("delivery")}</span>
          </button>
          <button
            type="button"
            disabled={!pickupAllowed}
            onClick={() => setFulfillmentType("pickup")}
            className={`h-10 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              fulfillmentType === "pickup"
                ? "bg-[#0F172A] text-white shadow-sm"
                : "text-slate-500 hover:text-[#0F172A]"
            }`}
          >
            <StoreIcon className="w-4 h-4" />
            <span>{t("pickup")}</span>
          </button>
        </div>

        {!deliveryAllowed && !pickupAllowed ? (
          <p role="alert" className="text-xs text-rose-600">Savatdagi do‘konlar uchun umumiy olish yoki to‘lov usuli yo‘q. Savatga qaytib, mahsulotlarni alohida buyurtma qiling.</p>
        ) : fulfillmentType === "delivery" ? (
          <div className="space-y-2">
            <p className="text-xs text-slate-500">Sotuvchi buyurtmani qabul qilganda taksi haqini qo‘shadi. Yakuniy summani «Buyurtmalarim»da tekshirib, jo‘natishdan oldin sotuvchi kartasiga o‘tkazing. Haydovchiga sotuvchi to‘laydi.</p>
            <label className="text-xs font-medium text-slate-500 block">{t("deliveryLocation")} *</label>
            <LocationPicker value={coords} onChange={(point) => { setCoords(point); setError(null); }} height={240} />
            {coords ? (
              <p className="text-[11px] font-medium text-emerald-700">
                {t("selectedLocation")}: {coords.latitude.toFixed(6)}, {coords.longitude.toFixed(6)}
              </p>
            ) : (
              <p className="text-[11px] text-rose-600">{t("mapPickRequired")}</p>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-500 bg-[#F3F5F9] p-3 rounded-xl">
            {t("pickupDetails")}
          </p>
        )}
      </div>

      {/* Image 6 Card 3: Payment Method */}
      <div className="bg-white rounded-2xl border border-slate-200/70 p-4 sm:p-5 shadow-sm space-y-3">
        <h2 className="text-base font-black text-[#0F172A]">{t("paymentMethod")}</h2>

        {fulfillmentType === "pickup" && <button
          type="button"
          onClick={() => setPickupPayment("cash_on_delivery")}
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
        </button>}

        {cardPaymentAvailable && (
        <button
          type="button"
          disabled={fulfillmentType === "delivery"}
          onClick={() => setPickupPayment("card_on_delivery")}
          className="w-full h-12 px-3.5 rounded-xl bg-[#ECEEF2] flex items-center justify-between text-sm font-semibold text-[#0F172A]"
        >
          <span className="inline-flex items-center gap-2.5">
            <CreditCard className="w-4 h-4 text-[#0F172A]" />
            {t("cardTransfer")}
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
        )}

        {!cardPaymentAvailable && pickupAllowed && (
          <p className="text-[11px] leading-relaxed text-slate-500">
            {t("cardPaymentUnavailable")}
          </p>
        )}

        <div>
          <label className="text-xs font-medium text-slate-500 block mb-1">{t("optionalComment")}</label>
          <input
            type="text"
            maxLength={500}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t("courierCommentPlaceholder")}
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
            <a href="/xaridor/oferta" target="_blank" rel="noopener noreferrer" className="underline"><strong>{t("publicOffer")}</strong></a> {t("offerTerms")}
          </span>
        </label>
      </div>

      {/* Image 6 Card 4: Order Summary */}
      <div className="bg-white rounded-2xl border border-slate-200/70 p-4 sm:p-5 shadow-sm space-y-3">
        <h2 className="text-base font-black text-[#0F172A]">{t("orderSummary")}</h2>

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
            <span>{t("goods")}</span>
            <span className="font-semibold text-[#0F172A]">{formatPrice(grandSubtotal)}</span>
          </div>
          {specialistDiscount > 0 && (
            <div className="flex justify-between text-sm text-emerald-700">
              <span>Specialist chegirmasi (15%)</span><span>−{formatPrice(specialistDiscount)}</span>
            </div>
          )}
          <div className="flex items-center justify-between pt-1">
            <span className="text-base font-black text-[#0F172A]">{fulfillmentType === "delivery" ? "Taksi haqisiz jami" : t("grandTotal")}</span>
            <span className="text-lg font-black text-[#0F172A]">{formatPrice(grandSubtotal - specialistDiscount)}</span>
          </div>
        </div>
      </div>

      <button
        type="submit"
        disabled={submitting || (!deliveryAllowed && !pickupAllowed)}
        aria-busy={submitting || undefined}
        className="w-full h-12 rounded-2xl bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition"
      >
        {submitting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{t("submitting")}</span>
          </>
        ) : (
          <>
            <span>{t("placeOrder")}</span>
            <ArrowRight className="w-4 h-4" />
          </>
        )}
      </button>
    </form>
  );
}
