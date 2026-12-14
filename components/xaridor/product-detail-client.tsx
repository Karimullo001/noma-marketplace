"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShoppingBag,
  Heart,
  MapPin,
  Star,
  Store as StoreIcon,
  Truck,
  Check,
  AlertCircle,
} from "lucide-react";
import { formatPrice, formatDateTashkent } from "@/lib/utils";
import type { Product, ProductVariant, Review } from "@/types/database";
import { useLocale } from "@/components/shared/locale-provider";
import { telegramImpact, telegramNotification, telegramSelectionChanged } from "@/lib/telegram/haptics";

interface ProductDetailClientProps {
  product: Product;
  reviews: Review[];
  initialFavorited: boolean;
}

export function ProductDetailClient({
  product,
  reviews,
  initialFavorited,
}: ProductDetailClientProps) {
  const router = useRouter();
  const { t } = useLocale();
  const variants = (product.variants || []).filter(variant => variant.active !== false);
  const inStockVariants = variants.filter((v) => v.stock_quantity > 0);
  const uniqueSizes = Array.from(new Set(variants.map((v) => v.size)));

  const [selectedImage, setSelectedImage] = useState(product.images?.[0] || "");
  const [selectedSize, setSelectedSize] = useState<string>(inStockVariants[0]?.size || uniqueSizes[0] || "");
  const [selectedVariantId, setVariantId] = useState<string | undefined>(inStockVariants[0]?.id);
  const selectedVariant = variants.find(v => v.id === selectedVariantId);
  const setSelectedVariant = (v: ProductVariant | null) => setVariantId(v?.id);
  const [quantity, setQuantity] = useState(1);
  const [favorited, setFavorited] = useState(initialFavorited);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [cartAdded, setCartAdded] = useState(false);
  const cartAttempt = useRef<{ fingerprint: string; key: string }>();
  const cartLock = useRef(false);
  useEffect(() => {
    setCartAdded(false);
    setFeedback(null);
  }, [selectedVariantId, quantity]);
  const galleryTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const selectedImageIndex = Math.max(0, product.images.indexOf(selectedImage));

  useEffect(() => {
    fetch("/api/xaridor/recently-viewed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_id: product.id }),
    }).catch(() => {});
  }, [product.id]);

  const selectGalleryImage = (index: number) => {
    const nextImage = product.images[index];
    if (!nextImage || nextImage === selectedImage) return;
    setSelectedImage(nextImage);
    telegramSelectionChanged();
  };

  const handleGalleryTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    galleryTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleGalleryTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = galleryTouchStartRef.current;
    galleryTouchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch || product.images.length < 2) return;

    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 44 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.2) return;

    const direction = deltaX < 0 ? 1 : -1;
    const nextIndex = (selectedImageIndex + direction + product.images.length) % product.images.length;
    selectGalleryImage(nextIndex);
  };

  // Colors available for selected size
  const variantsForSize = variants.filter((v) => v.size === selectedSize);

  const handleSizeSelect = (size: string) => {
    if (size !== selectedSize) telegramSelectionChanged();
    setSelectedSize(size);
    const matchingInStock = variants.find((v) => v.size === size && v.stock_quantity > 0);
    setSelectedVariant(matchingInStock || null);
    setQuantity(1);
    setFeedback(null);
  };

  const handleColorSelect = (variant: ProductVariant) => {
    if (variant.stock_quantity <= 0) return;
    if (variant.id !== selectedVariant?.id) telegramSelectionChanged();
    setSelectedVariant(variant);
    setQuantity(1);
    setFeedback(null);
  };

  const activePrice = product.discount_price ?? product.base_price;
  const hasDiscount = Boolean(
    product.discount_price && product.discount_price < product.base_price
  );
  const discountPct = hasDiscount
    ? Math.round(((product.base_price - product.discount_price!) / product.base_price) * 100)
    : 0;

  const addItemToCart = async (redirectCheckout: boolean) => {
    if (cartLock.current) return;
    if (cartAdded && redirectCheckout) {
      router.push("/xaridor/buyurtma");
      return;
    }
    if (!selectedVariant || selectedVariant.stock_quantity < quantity) {
      telegramNotification("warning");
      setFeedback({ ok: false, text: "Iltimos, omborda mavjud bo'lgan o'lcham va rangni tanlang." });
      return;
    }

    cartLock.current = true;
    telegramImpact("medium");
    setCartAdded(false);
    setSubmitting(true);
    setFeedback(null);
    try {
      const fingerprint = JSON.stringify([product.id, selectedVariant.id, quantity]);
      if (cartAttempt.current?.fingerprint !== fingerprint) {
        cartAttempt.current = { fingerprint, key: crypto.randomUUID() };
      }
      const res = await fetch("/api/xaridor/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Idempotency-Key": cartAttempt.current.key },
        body: JSON.stringify({
          product_id: product.id,
          variant_id: selectedVariant.id,
          quantity,
        }),
      });

      if (res.status === 401) {
        router.push(`/xaridor/kirish?next=${encodeURIComponent(`/xaridor/mahsulot/${product.slug}`)}`);
        return;
      }

      const data = await res.json();
      if (!res.ok) {
        telegramNotification("error");
        setFeedback({ ok: false, text: data.error || "Savatga qo'shib bo'lmadi." });
        return;
      }

      telegramNotification("success");
      cartAttempt.current = undefined;
      setCartAdded(true);
      if (redirectCheckout) {
        router.push("/xaridor/buyurtma");
      } else {
        router.refresh();
        setFeedback({ ok: true, text: "Mahsulot savatingizga qo'shildi!" });
      }
    } catch {
      telegramNotification("error");
      setFeedback({ ok: false, text: "Server bilan aloqa uzildi. Savat yangilanmadi." });
    } finally {
      cartLock.current = false;
      setSubmitting(false);
    }
  };

  const toggleFavorite = async () => {
    try {
      const res = await fetch("/api/xaridor/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: product.id, favorited: !favorited }),
      });
      if (res.status === 401) {
        router.push(`/xaridor/kirish?next=${encodeURIComponent(`/xaridor/mahsulot/${product.slug}`)}`);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ ok: false, text: data.error || "Saralanganlarga qo'shib bo'lmadi." });
        return;
      }
      setFavorited(Boolean(data.favorited));
      telegramImpact("light");
      router.refresh();
    } catch {
      setFeedback({ ok: false, text: "Server bilan aloqa uzildi. Qayta urinib ko'ring." });
    }
  };

  return (
    <div className="noma-spatial-detail space-y-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Gallery */}
        <div className="lg:col-span-7 flex flex-col-reverse sm:flex-row gap-4">
          {product.images.length > 1 && (
            <div className="flex sm:flex-col gap-3 overflow-x-auto">
              {product.images.map((img, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-pressed={selectedImage === img}
                  onClick={() => selectGalleryImage(idx)}
                  className={`noma-tactile-choice w-16 h-20 rounded-xl overflow-hidden border-2 shrink-0 ${
                    selectedImage === img ? "border-accent" : "border-border opacity-75"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}

          <div
            className="noma-spatial-detail-image noma-gallery-image relative flex-1 aspect-[3/4] rounded-3xl overflow-hidden bg-muted border border-border"
            style={{ viewTransitionName: `noma-product-${product.id}` } as React.CSSProperties}
            onTouchStart={handleGalleryTouchStart}
            onTouchEnd={handleGalleryTouchEnd}
            role="group"
            aria-label="Mahsulot rasmlari"
          >
            {selectedImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={selectedImage} alt={product.name} draggable={false} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                <ShoppingBag className="w-12 h-12 opacity-40" />
              </div>
            )}

            {product.images.length > 1 && (
              <div className="noma-gallery-indicators absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-2.5 py-1.5" aria-hidden="true">
                {product.images.map((_, index) => (
                  <span
                    key={index}
                    className={index === selectedImageIndex ? "noma-gallery-indicator is-active" : "noma-gallery-indicator"}
                  />
                ))}
              </div>
            )}

            {hasDiscount && (
              <span className="absolute top-4 left-4 bg-accent text-white text-xs font-bold px-3 py-1 rounded-lg shadow-sm">
                -{discountPct}% Chegirma
              </span>
            )}

            <button
              type="button"
              onClick={toggleFavorite}
              className="noma-favorite-button absolute top-4 right-4 w-10 h-10 rounded-full bg-white/90 flex items-center justify-center shadow"
              aria-label="Saralash"
              aria-pressed={favorited}
            >
              <Heart className={`w-5 h-5 ${favorited ? "fill-rose-600 text-rose-600" : "text-primary"}`} />
            </button>
          </div>
        </div>

        {/* Info & Variant Picker */}
        <div className="lg:col-span-5 space-y-6">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-bold uppercase tracking-wider text-accent">
                {product.brand?.name || product.category?.name || "Moda"}
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-primary">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                {Number(product.rating || 0).toFixed(1)} ({product.review_count} sharh)
              </span>
            </div>
            <h1 className="text-2xl font-black text-primary leading-tight">{product.name}</h1>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-border space-y-1">
            <div className="flex items-baseline gap-3">
              <span className="text-2xl sm:text-3xl font-black text-primary">
                {formatPrice(activePrice)}
              </span>
              {hasDiscount && (
                <span className="text-sm text-muted-foreground line-through">
                  {formatPrice(product.base_price)}
                </span>
              )}
            </div>
            <p className="text-xs text-accent font-medium">
              {product.store?.delivery_mode === "pickup_only"
                ? "Faqat do‘kondan olib ketish. Naqd to‘lash mumkin."
                : product.store?.delivery_mode === "delivery"
                  ? "Faqat taksida yetkazish. Oldindan karta orqali to‘lanadi."
                  : "Taksida yetkazish uchun oldindan karta orqali to‘lanadi. Do‘kondan olib ketishda naqd to‘lash mumkin."}
            </p>
          </div>

          {/* Size Selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-primary">{t("chooseSize")}</span>
              <span className="text-muted-foreground">{selectedSize || "Tanlanmagan"}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {uniqueSizes.map((size) => {
                const hasStock = variants.some((v) => v.size === size && v.stock_quantity > 0);
                const isSelected = selectedSize === size;
                return (
                  <button
                    key={size}
                    type="button"
                    disabled={!hasStock}
                    onClick={() => handleSizeSelect(size)}
                    className={`noma-tactile-choice px-4 py-2 rounded-xl text-xs font-bold border transition ${
                      !hasStock
                        ? "bg-muted text-muted-foreground/50 border-border line-through cursor-not-allowed"
                        : isSelected
                        ? "bg-primary text-white border-primary"
                        : "bg-white text-primary border-border hover:border-accent"
                    }`}
                  >
                    {size}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Selection */}
          {variantsForSize.length > 0 && (
            <div className="space-y-2">
              <span className="text-xs font-bold text-primary block">{t("colorAndStock")}</span>
              <div className="flex flex-wrap gap-2">
                {variantsForSize.map((v) => {
                  const outOfStock = v.stock_quantity <= 0;
                  const isSelected = selectedVariant?.id === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={outOfStock}
                      onClick={() => handleColorSelect(v)}
                      className={`noma-tactile-choice inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border transition ${
                        outOfStock
                          ? "bg-muted text-muted-foreground/60 border-border cursor-not-allowed line-through"
                          : isSelected
                          ? "border-accent bg-accent-50 text-accent font-bold"
                          : "bg-white border-border text-primary hover:border-accent"
                      }`}
                    >
                      {v.color_hex && (
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-border shrink-0"
                          style={{ backgroundColor: v.color_hex }}
                        />
                      )}
                      <span>{v.color}</span>
                      <span className="text-[11px] opacity-75">
                        ({outOfStock ? "Tugagan" : `${v.stock_quantity} dona`})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity & Actions */}
          <div className="flex items-center gap-4">
            <span className="text-xs font-bold text-primary">{t("quantity")}</span>
            <div className="inline-flex items-center border border-border rounded-xl bg-white">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="noma-tactile-choice w-9 h-9 font-bold text-primary"
              >
                -
              </button>
              <span className="w-10 text-center text-xs font-bold">{quantity}</span>
              <button
                type="button"
                onClick={() =>
                  setQuantity((q) => Math.min(50, selectedVariant?.stock_quantity || 1, q + 1))
                }
                className="noma-tactile-choice w-9 h-9 font-bold text-primary"
              >
                +
              </button>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 border ${
                feedback.ok
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-rose-50 text-rose-800 border-rose-200"
              }`}
            >
              {feedback.ok ? <Check className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={submitting || !selectedVariant || selectedVariant.stock_quantity <= 0}
              onClick={() => addItemToCart(false)}
              className="noma-tactile-button py-3.5 px-4 rounded-xl bg-primary hover:bg-primary-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold transition"
            >
              <span key={cartAdded ? "added" : "idle"} className="noma-button-state-label inline-flex items-center justify-center gap-1.5" aria-live="polite">
                {cartAdded ? <><Check className="h-4 w-4" /> Qo&apos;shildi</> : "Savatga qo'shish"}
              </span>
            </button>
            <button
              type="button"
              disabled={submitting || !selectedVariant || selectedVariant.stock_quantity <= 0}
              onClick={() => addItemToCart(true)}
              className="noma-tactile-button py-3.5 px-4 rounded-xl bg-accent hover:bg-accent-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold transition"
            >
              Hozir sotib olish
            </button>
          </div>

          {/* Store & Delivery Info */}
          {product.store && (
            <div className="p-4 rounded-2xl bg-white border border-border space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <StoreIcon className="w-4 h-4 text-accent" />
                  <div>
                    <div className="text-xs font-bold text-primary">{product.store.name}</div>
                    <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> {product.store.address}
                    </div>
                  </div>
                </div>
                <Link
                  href={`/xaridor/dokon/${product.store.slug}`}
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Do&apos;kon &rarr;
                </Link>
              </div>
              <div className="pt-2 border-t border-border text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-accent shrink-0" />
                <span>{product.store.delivery_mode === "pickup_only" ? t("pickup") : t("deliveryByStore")}</span>
              </div>
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-border">
            <h2 className="text-sm font-bold text-primary">{t("productAbout")}</h2>
            <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
              {product.description}
            </p>
            {product.material && (
              <p className="text-xs text-primary">
                <strong>{t("material")}</strong> {product.material}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Reviews */}
      <section className="pt-8 border-t border-border space-y-4">
        <h2 className="text-lg font-bold text-primary">Xaridorlar sharhlari ({reviews.length})</h2>
        {reviews.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("reviewsEmpty")}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {reviews.map((r) => (
              <div key={r.id} className="p-4 rounded-2xl bg-white border border-border space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-primary">{r.customer?.full_name || "Xaridor"}</span>
                  <span className="text-muted-foreground">{formatDateTashkent(r.created_at)}</span>
                </div>
                <div className="text-amber-500 text-xs font-bold">
                  {"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}
                </div>
                <p className="text-xs text-foreground">{r.comment}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
