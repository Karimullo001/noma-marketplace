"use client";

import { OrderTransfer } from "@/components/shared/order-transfer";
import { TransferLinks } from "@/components/shared/transfer-links";
import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Package, Store as StoreIcon, Truck, Phone, Star, CheckCircle2 } from "lucide-react";
import { formatDateTashkent, formatPrice, fulfillmentLabel } from "@/lib/utils";
import type { Order } from "@/types/database";
import { useLocale } from "@/components/shared/locale-provider";

export function OrdersClient({
  orders,
  reviewedPairs,
}: {
  orders: Order[];
  reviewedPairs: string[]; // `${order_id}:${product_id}`
}) {
  const router = useRouter();
  const { t } = useLocale();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<{ orderId: string; productId: string; productName: string } | null>(null);
  const [postingReview, setPostingReview] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copiedCardOrderId, setCopiedCardOrderId] = useState<string | null>(null);

  const handleOrderAction = async (orderId: string, action: "confirm_delivered" | "cancel") => {
    setBusyId(orderId);
    setError(null);
    try {
      const res = await fetch(`/api/xaridor/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Amalni bajarib bo'lmadi");
        return;
      }
      router.refresh();
    } catch {
      setError("Server bilan aloqa uzildi. Buyurtma holati yangilanmadi.");
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget || postingReview) return;
    setPostingReview(true);
    setError(null);
    try {
      const res = await fetch("/api/xaridor/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_id: reviewTarget.orderId,
          product_id: reviewTarget.productId,
          rating,
          comment,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Sharh yuborilmadi");
        return;
      }
      setReviewTarget(null);
      setComment("");
      router.refresh();
    } catch {
      setError("Server bilan aloqa uzildi. Sharh yuborilmadi.");
    } finally {
      setPostingReview(false);
    }
  };

  if (orders.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-border p-12 text-center space-y-2">
        <Package className="w-10 h-10 text-muted-foreground mx-auto opacity-50" />
        <h2 className="text-base font-bold text-primary">{t("noOrders")}</h2>
        <p className="text-xs text-muted-foreground">{t("ordersEmptyHint")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
          {error}
        </div>
      )}

      {reviewTarget && (
        <form onSubmit={handleReviewSubmit} className="bg-white rounded-2xl border-2 border-accent p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-primary">
              {t("leaveReview")}:  {reviewTarget.productName}
            </h3>
            <button type="button" onClick={() => setReviewTarget(null)} className="text-xs text-muted-foreground">
              {t("close")}
            </button>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span>{t("rating")}</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                aria-label={String(n)}
                aria-pressed={rating === n}
                onClick={() => setRating(n)}
                className={`p-1 ${n <= rating ? "text-amber-500" : "text-gray-300"}`}
              >
                <Star className="w-5 h-5 fill-current" />
              </button>
            ))}
          </div>
          <textarea
            required
            id="review-comment"
            minLength={3}
            maxLength={1000}
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={t("reviewPlaceholder")}
            className="w-full rounded-xl border border-border p-3 text-xs bg-background"
          />
          <button
            disabled={postingReview}
            type="submit"
            className="px-4 py-2 rounded-xl bg-accent text-white text-xs font-bold"
          >
            Sharhni yuborish
          </button>
        </form>
      )}

      {orders.map((order) => (
        <div key={order.id} className="bg-white rounded-2xl border border-border overflow-hidden">
          <div className="p-4 sm:p-5 bg-muted/50 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-mono font-bold text-primary">{order.order_number}</span>
                <span className="text-xs text-muted-foreground">• {formatDateTashkent(order.created_at)}</span>
              </div>
              <div className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
                <StoreIcon className="w-3.5 h-3.5 text-accent" />
                <span>{order.store?.name}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-accent-50 text-accent border border-accent-200">
                {fulfillmentLabel(order.status, order.fulfillment_type)}
              </span>
              {order.status === "delivered" && (
                <Link href={`/xaridor/qaytarish?order=${order.id}`} className="text-accent font-semibold hover:underline text-xs">Qaytarish</Link>
              )}
              {order.status === "shipped" && (order.payment_method !== "card_on_delivery" || order.payment_status === "paid") && (
                <button
                  type="button"
                  disabled={busyId === order.id}
                  onClick={() => handleOrderAction(order.id, "confirm_delivered")}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Qabul qildim
                </button>
              )}
              {(order.status === "pending" || order.status === "accepted") && !(order.payment_method === "card_on_delivery" && ["pending", "paid"].includes(order.payment_status)) && (
                <button
                  type="button"
                  disabled={busyId === order.id}
                  onClick={() => handleOrderAction(order.id, "cancel")}
                  className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold"
                >
                  Bekor qilish
                </button>
              )}
            </div>
          </div>

          <div className="p-4 sm:p-5 divide-y divide-border">
            {(order.items || []).map((item) => {
              const alreadyReviewed = reviewedPairs.includes(`${order.id}:${item.product_id}`);
              return (
                <div key={item.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    {item.product_image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.product_image}
                        alt={item.product_name}
                        className="w-12 h-14 rounded-lg object-cover border border-border shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-primary truncate">{item.product_name}</div>
                      <div className="text-muted-foreground">
                        {item.size} • {item.color} • {item.quantity} dona
                      </div>
                      {order.status === "delivered" && !alreadyReviewed && (
                        <button
                          type="button"
                          onClick={() => {
                            setRating(5);
                            setComment("");
                            setError(null);
                            setReviewTarget({
                              orderId: order.id,
                              productId: item.product_id,
                              productName: item.product_name,
                            });
                            requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("#review-comment")?.focus());
                          }}
                          className="text-accent font-semibold hover:underline mt-1 inline-block"
                        >
                          Sharh qoldirish &rarr;
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="font-bold text-primary shrink-0">{formatPrice(item.total_price)}</div>
                </div>
              );
            })}
          </div>

          <div className="p-4 sm:p-5 bg-muted/30 border-t border-border grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1 text-muted-foreground">
              <div className="font-bold text-primary inline-flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-accent" /> {order.fulfillment_type === "pickup" ? "Do‘kondan olib ketish" : "Taksida yetkazish"}
              </div>
              <div>Manzil: {order.fulfillment_type === "pickup" ? order.store?.address || order.delivery_address : order.delivery_address}</div>
              {order.fulfillment_type === "pickup" && order.status === "ready" && (
                <>
                  {order.pickup_code && <div>Olib ketish kodi: <strong>{order.pickup_code}</strong>. Faqat do‘konda, buyurtmani olayotganda ko‘rsating.</div>}
                  {order.pickup_expires_at && <div>Olib ketish muddati: {formatDateTashkent(order.pickup_expires_at)}</div>}
                </>
              )}
              {order.fulfillment_type === "delivery" && order.payment_method === "card_on_delivery" && (
                <div>{order.status === "pending" ? "Sotuvchi qabul qilganda taksi haqini qo‘shadi." : "Taksi haqini sotuvchi to‘laydi."}</div>
              )}
              {order.delivery?.estimated_time && <div>Taxminiy vaqt: {order.delivery.estimated_time}</div>}
              {order.delivery?.courier_contact && (
                <div className="text-primary font-semibold inline-flex items-center gap-1">
                  <Phone className="w-3 h-3 text-accent" /> Taksi: {order.delivery.courier_contact}
                </div>
              )}
              {order.delivery?.tracking_note && <div>Izoh: {order.delivery.tracking_note}</div>}
            </div>

            <div className="md:text-right space-y-1">
              <div className="text-muted-foreground">
                Mahsulotlar: {formatPrice(order.subtotal)} + Yetkazish: {formatPrice(order.delivery_fee)}
              </div>
              {order.subtotal + order.delivery_fee > order.total_amount && (
                <div className="text-emerald-700">Chegirma: −{formatPrice(order.subtotal + order.delivery_fee - order.total_amount)}</div>
              )}
              <div className="text-base font-black text-primary">
                Jami: {formatPrice(order.total_amount)}
              </div>
              <div className="text-[11px] text-muted-foreground">
                To&apos;lov: {order.payment_method === "card_on_delivery" ? "Karta o'tkazmasi" : "Naqd pul"} ({["paid", "paid_to_seller"].includes(order.payment_status) ? "To'langan" : order.payment_status === "pending" ? "Tekshiruvda" : "To'lanmagan"})
              </div>
              {order.payment_method === "card_on_delivery" && order.payment_status === "unpaid" && (
                ["pending", "rejected", "cancelled"].includes(order.status) ? (
                  order.status === "pending" ? (
                    <p className="text-[11px] text-slate-500 mt-2">
                      Sotuvchi buyurtmani qabul qilgach, karta rekvizitlari shu yerda ko&apos;rsatiladi.
                    </p>
                  ) : null
                ) : order.store?.payment_card_number ? (
                  <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50/70 p-3 text-left space-y-2">
                    <div className="text-[11px] font-bold text-slate-700">{t("sellerCardDetails")}</div>
                    {order.store.payment_card_holder_name && (
                      <div className="text-[11px] text-slate-600">{order.store.payment_card_holder_name}</div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-bold tracking-wide text-primary">
                        {order.store.payment_card_number.replace(/(\d{4})(?=\d)/g, "$1 ")}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(order.store!.payment_card_number!);
                            setCopiedCardOrderId(order.id);
                          } catch {
                            setError("Karta raqamini nusxalab bo'lmadi. Qo'lda belgilang.");
                          }
                        }}
                        className="shrink-0 rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-violet-800"
                      >
                        {copiedCardOrderId === order.id ? "Nusxalandi" : "Nusxalash"}
                      </button>
                    </div>
                    <TransferLinks clickUrl={order.store.click_url} paymeUrl={order.store.payme_url} />
                    <p className="text-[10px] leading-relaxed text-slate-600">
                      O&apos;tkazishdan oldin buyurtma summasi va karta egasini tekshiring. O‘tkazgach, bank chekidagi operatsiya raqamini yuboring.
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-rose-700 mt-2">
                    Karta rekviziti hozircha mavjud emas. Sotuvchi bilan bog&apos;laning.
                  </p>
                )
              )}
              {(order.store?.payment_card_number || order.payment_status === "pending") && <OrderTransfer order={order} />}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
