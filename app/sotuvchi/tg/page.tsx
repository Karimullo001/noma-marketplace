"use client";

import React, { useRef, useState, useCallback } from "react";
import Link from "next/link";
import Script from "next/script";
import {
  BarChart3,
  PlusCircle,
  Package,
  Store as StoreIcon,
  AlertTriangle,
  Loader2,
  Clock,
  Phone,
  MapPin,
  Zap,
  AlertCircle,
  MessageSquareWarning,
  RefreshCw,
  Boxes,
  ImagePlus,
} from "lucide-react";
import { formatPrice, ORDER_STATUS_UZ, SELLER_NEXT_STATUSES } from "@/lib/utils";
import type { OrderStatus } from "@/types/database";
import { NomaLogo } from "@/components/shared/noma-logo";
import { LocaleSwitcher } from "@/components/shared/locale-switcher";
import { useLocale } from "@/components/shared/locale-provider";
import type { TranslationKey } from "@/lib/i18n";
import { SimpleLineChart, type LineChartPoint } from "@/components/shared/line-chart";

type TabType = "stats" | "add" | "inventory" | "orders" | "store" | "support";

interface ProductVariantItem {
  id: string;
  size: string;
  color: string;
  stock_quantity: number;
}

interface SellerProductItem {
  id: string;
  name: string;
  base_price: number;
  discount_price: number | null;
  images: string[];
  is_active: boolean;
  is_archived: boolean;
  variants: ProductVariantItem[];
}

interface DailySeries {
  date: string;
  label: string;
  orders: number;
  revenue: number;
}

interface StoreData {
  id: string;
  name: string;
  description: string;
  address: string;
  city: string;
  category: string;
  phone: string;
  logo_url: string | null;
  payment_card_number?: string;
  payment_card_holder_name?: string;
  social_links?: {
    banner_url?: string;
    working_hours?: string;
    telegram?: string;
    instagram?: string;
  };
}

interface CategoryItem {
  id: string;
  name: string;
  slug: string;
}

interface OrderItem {
  id: string;
  order_number: string;
  status: OrderStatus;
  total_amount: number;
  payment_method: string;
  fulfillment_type: string;
  customer_name: string;
  customer_phone: string;
  delivery_city: string;
  delivery_address: string;
  delivery_notes: string | null;
  created_at: string;
  items?: Array<{
    id: string;
    product_name: string;
    size: string;
    color: string;
    quantity: number;
    unit_price: number;
    total_price?: number;
  }>;
}

const NEXT_ORDER_ACTION: Partial<Record<OrderStatus, { status: OrderStatus; label: string }>> = {
  accepted: { status: SELLER_NEXT_STATUSES.accepted[0], label: "Tayyorlashni boshlash" },
  preparing: { status: SELLER_NEXT_STATUSES.preparing[0], label: "Yetkazishga tayyor" },
  ready: { status: SELLER_NEXT_STATUSES.ready[0], label: "Kuryerga topshirildi" },
  shipped: { status: SELLER_NEXT_STATUSES.shipped[0], label: "Yetkazildi deb belgilash" },
};

const ORDER_STATUS_KEYS: Partial<Record<OrderStatus, TranslationKey>> = {
  new: "orderStatusPending",
  pending: "orderStatusPending",
  accepted: "orderStatusAccepted",
  preparing: "orderStatusPreparing",
  ready: "orderStatusReady",
  shipped: "orderStatusShipped",
  delivered: "orderStatusDelivered",
  cancelled: "orderStatusCancelled",
  rejected: "orderStatusRejected",
};

const NEXT_ACTION_LABEL_KEYS: Partial<Record<OrderStatus, TranslationKey>> = {
  accepted: "startPreparing",
  preparing: "readyForDelivery",
  ready: "handToCourier",
  shipped: "markDelivered",
};

const CLOTHING_SIZES = ["XS", "S", "M", "L", "XL", "XXL"];
const SHOE_SIZES = ["36", "37", "38", "39", "40", "41", "42", "43", "44", "45"];
const ACCESSORY_SIZES = ["Standart", "S", "M", "L"];

function getCategorySizeType(catName?: string, catSlug?: string): "shoes" | "accessories" | "clothing" {
  const txt = `${catName || ""} ${catSlug || ""}`.toLowerCase();
  if (
    txt.includes("oyoq") ||
    txt.includes("poyabzal") ||
    txt.includes("tufli") ||
    txt.includes("krossofka") ||
    txt.includes("etik") ||
    txt.includes("shoe")
  ) {
    return "shoes";
  }
  if (txt.includes("aksessuar") || txt.includes("sumka") || txt.includes("soat") || txt.includes("kamar")) {
    return "accessories";
  }
  return "clothing";
}
const COLORS = [
  { name: "Qora", hex: "#111827" },
  { name: "Oq", hex: "#F9FAFB" },
  { name: "Ko'k", hex: "#1D4ED8" },
  { name: "Kulrang", hex: "#6B7280" },
  { name: "Jigarrang", hex: "#78350F" },
  { name: "Qizil", hex: "#DC2626" },
];

export default function SellerMiniAppPage() {
  const initStartedRef = useRef(false);
  const [authStatus, setAuthStatus] = useState<"loading" | "ready" | "error">("loading");
  const [authError, setAuthError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabType>("stats");
  const { t } = useLocale();

  const [store, setStore] = useState<StoreData | null>(null);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [products, setProducts] = useState<SellerProductItem[]>([]);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [stockSavingId, setStockSavingId] = useState<string | null>(null);
  const [rejectingOrderId, setRejectingOrderId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>(t("rejectNoStock"));
  const [statusSavingId, setStatusSavingId] = useState<string | null>(null);
  const [orderNotice, setOrderNotice] = useState<string | null>(null);
  const [stats, setStats] = useState({
    totalOrders: 0,
    pendingOrders: 0,
    totalRevenue: 0,
    activeProducts: 0,
    lowStockCount: 0,
  });

  const [dailySeries, setDailySeries] = useState<DailySeries[]>([]);

  // Fast 1-min product form
  const [prodName, setProdName] = useState("");
  const [prodPrice, setProdPrice] = useState("");
  const [prodCat, setProdCat] = useState("");
  const [prodGender, setProdGender] = useState<"men" | "women" | "children" | "sport" | "accessories" | "unisex">("unisex");
  const [prodImageFile, setProdImageFile] = useState<File | null>(null);
  const [prodImagePreview, setProdImagePreview] = useState<string | null>(null);
  const [prodImageUploading, setProdImageUploading] = useState(false);
  const [prodDesc, setProdDesc] = useState("");
  const [selectedSizes, setSelectedSizes] = useState<string[]>(["M", "L"]);
  const [selectedColor, setSelectedColor] = useState(COLORS[0]);
  const [stockPerSize, setStockPerSize] = useState("10");
  const [prodSaving, setProdSaving] = useState(false);
  const [prodNotice, setProdNotice] = useState<string | null>(null);

  // Store settings form
  const [stName, setStName] = useState("");
  const [stPhone, setStPhone] = useState("");
  const [stAddress, setStAddress] = useState("");
  const [stHours, setStHours] = useState("09:00 - 21:00");
  const [stLogo, setStLogo] = useState("");
  const [stBanner, setStBanner] = useState("");
  const [stDesc, setStDesc] = useState("");
  const [stCategory, setStCategory] = useState("Kiyim-kechak");
  const [stCardNumber, setStCardNumber] = useState("");
  const [stCardHolderName, setStCardHolderName] = useState("");
  const [stSaving, setStSaving] = useState(false);
  const [stAssetUploading, setStAssetUploading] = useState<"logo" | "banner" | null>(null);
  const [stNotice, setStNotice] = useState<string | null>(null);

  // Complaint form
  const [compSubject, setCompSubject] = useState("");
  const [compDesc, setCompDesc] = useState("");
  const [compSaving, setCompSaving] = useState(false);
  const [compNotice, setCompNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/sotuvchi/mini-app");
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          setAuthError("Sotuvchi kabinetiga kirish uchun avval tizimga kiring.");
          setAuthStatus("error");
          return;
        }
        throw new Error("Ma'lumot yuklanmadi");
      }
      const data = await res.json();
      setStore(data.store);
      setCategories(data.categories || []);
      if (data.categories?.[0] && !prodCat) {
        setProdCat(data.categories[0].id);
      }
      setProducts(data.products || []);
      setOrders(data.orders || []);
      if (data.stats) setStats(data.stats);
      setDailySeries(data.dailySeries || []);

      if (data.store) {
        setStName(data.store.name || "");
        setStPhone(data.store.phone || "");
        setStAddress(data.store.address || "");
        setStHours(data.store.social_links?.working_hours || "09:00 - 21:00");
        setStLogo(data.store.logo_url || "");
        setStBanner(data.store.social_links?.banner_url || "");
        setStDesc(data.store.description || "");
        setStCategory(data.store.category || "Kiyim-kechak");
        setStCardNumber(data.store.payment_card_number || "");
        setStCardHolderName(data.store.payment_card_holder_name || "");
      }
      setAuthStatus("ready");
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : "Xatolik yuz berdi");
      setAuthStatus("error");
    }
  }, [prodCat]);

  const initTelegram = useCallback(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tg = typeof window !== "undefined" ? (window as any).Telegram?.WebApp : null;
    if (tg && tg.initData) {
      try {
        tg.ready();
        tg.expand();
        const authRes = await fetch("/api/auth/telegram-seller-webapp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ initData: tg.initData }),
        });
        const authData = await authRes.json();
        if (!authRes.ok || !authData.ok) {
          setAuthError(authData.error || "Telegram orqali kirish tasdiqlanmadi.");
          setAuthStatus("error");
          return;
        }
      } catch {
        // Fallback to existing browser session check
      }
    }
    await loadData();
  }, [loadData]);

  const handleScriptReady = useCallback(() => {
    if (initStartedRef.current) return;
    initStartedRef.current = true;
    void initTelegram();
  }, [initTelegram]);

  const toggleSize = (sz: string) => {
    setSelectedSizes((prev) =>
      prev.includes(sz) ? prev.filter((s) => s !== sz) : [...prev, sz]
    );
  };

  const handleQuickProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProdNotice(null);
    if (!prodName.trim() || !prodPrice || !prodCat || selectedSizes.length === 0 || !prodImageFile) {
      setProdNotice("❌ Mahsulot ma'lumotlarini to'ldiring, o'lcham va galereyadan kamida 1 ta rasm tanlang.");
      return;
    }

    setProdSaving(true);
    try {
      // Upload a real gallery photo; never publish a sample image or remote URL.
      setProdImageUploading(true);
      const formData = new FormData();
      formData.append("file", prodImageFile!);
      const uploadRes = await fetch("/api/sotuvchi/upload", {
        method: "POST",
        body: formData,
      });
      const uploadData = await uploadRes.json();
      setProdImageUploading(false);
      if (!uploadRes.ok) {
        setProdNotice(`❌ Rasm yuklanmadi: ${uploadData.error || "Xatolik"}`);
        return;
      }
      const imageUrl = uploadData.url;

      const qty = Math.max(0, parseInt(stockPerSize, 10) || 1);
      const variants = selectedSizes.map((size) => ({
        size,
        color: selectedColor.name,
        color_hex: selectedColor.hex,
        stock_quantity: qty,
      }));

      const res = await fetch("/api/sotuvchi/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: prodName.trim(),
          description: prodDesc.trim() || `${prodName.trim()} — sifatli moda mahsuloti`,
          category_id: prodCat,
          gender: prodGender,
          condition: "new",
          base_price: Number(prodPrice),
          images: [imageUrl],
          variants,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setProdNotice(`❌ ${data.error || "Saqlashda xatolik"}`);
        return;
      }

      setProdNotice("✅ Mahsulot 1 daqiqada muvaffaqiyatli joylandi!");
      setProdName("");
      setProdPrice("");
      setProdImageFile(null);
      setProdImagePreview(null);
      setProdDesc("");
      await loadData();
    } catch {
      setProdNotice("❌ Tarmoq xatoligi.");
    } finally {
      setProdSaving(false);
    }
  };

  const handleStoreAssetChange = async (file: File | undefined, kind: "logo" | "banner") => {
    if (!file) return;
    setStNotice(null);
    setStAssetUploading(kind);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const uploadRes = await fetch("/api/sotuvchi/upload", { method: "POST", body: formData });
      const uploadData = await uploadRes.json();
      if (!uploadRes.ok || !uploadData.url) {
        setStNotice(`❌ Rasm yuklanmadi: ${uploadData.error || "Xatolik"}`);
        return;
      }
      if (kind === "logo") setStLogo(uploadData.url);
      else setStBanner(uploadData.url);
      setStNotice(kind === "logo" ? "✅ Do'kon logotipi yuklandi." : "✅ Do'kon banneri yuklandi.");
    } catch {
      setStNotice("❌ Rasm yuklashda tarmoq xatoligi.");
    } finally {
      setStAssetUploading(null);
    }
  };

  const handleStoreUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setStNotice(null);
    setStSaving(true);
    try {
      const res = await fetch("/api/sotuvchi/store", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: stName,
          description: stDesc || `${stName} — NOMA ishonchli do'koni`,
          address: stAddress,
          city: "Namangan",
          category: stCategory,
          phone: stPhone,
          logo_url: stLogo || null,
          banner_url: stBanner || null,
          working_hours: stHours,
          payment_card_number: stCardNumber.replace(/\D/g, "") || undefined,
          payment_card_holder_name: stCardHolderName.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStNotice(`❌ ${data.error || "Saqlanmadi"}`);
        return;
      }
      setStNotice("✅ Do'kon ma'lumotlari yangilandi!");
      await loadData();
    } catch {
      setStNotice("❌ Server xatoligi.");
    } finally {
      setStSaving(false);
    }
  };

  const handleOrderStatus = async (orderId: string, newStatus: OrderStatus, trackingNote?: string) => {
    setStatusSavingId(orderId);
    setOrderNotice(null);
    try {
      const res = await fetch(`/api/sotuvchi/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: newStatus,
          ...(trackingNote ? { tracking_note: trackingNote } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOrderNotice(data.error || "Buyurtma holatini yangilab bo'lmadi.");
        return;
      }
      setRejectingOrderId(null);
      setRejectReason(t("rejectNoStock"));
      await loadData();
    } catch {
      setOrderNotice("Server bilan bog'lanishda xatolik.");
    } finally {
      setStatusSavingId(null);
    }
  };

  const handleStockUpdate = async (variantId: string, newQty: number) => {
    const safeQty = Math.max(0, newQty);
    setStockSavingId(variantId);
    try {
      const res = await fetch("/api/sotuvchi/stock", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variant_id: variantId, stock_quantity: safeQty }),
      });
      if (res.ok) {
        setProducts((prev) =>
          prev.map((p) => ({
            ...p,
            variants: p.variants.map((v) =>
              v.id === variantId ? { ...v, stock_quantity: safeQty } : v
            ),
          }))
        );
      }
    } catch {
      // ignore
    } finally {
      setStockSavingId(null);
    }
  };

  const handleSendComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setCompNotice(null);
    setCompSaving(true);
    try {
      const res = await fetch("/api/complaints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: compSubject,
          description: compDesc,
          target_type: "platform",
          phone: stPhone,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCompNotice(`❌ ${data.error || "Yuborilmadi"}`);
        return;
      }
      setCompNotice("✅ Murojaatingiz Admin Mini App va botiga yuborildi!");
      setCompSubject("");
      setCompDesc("");
    } catch {
      setCompNotice("❌ Tarmoq xatoligi.");
    } finally {
      setCompSaving(false);
    }
  };

  if (authStatus === "loading") {
    return (
      <div className="noma-app-shell min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-3">
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onReady={handleScriptReady} />
        <Loader2 className="w-8 h-8 text-accent-600 animate-spin" />
        <p className="text-sm font-bold text-primary">{t("sellerMiniLoading")}</p>
      </div>
    );
  }

  if (authStatus === "error") {
    return (
      <div className="noma-app-shell min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onReady={handleScriptReady} />
        <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-black text-primary">{t("accessDenied")}</h2>
        <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">{authError}</p>
        <a
          href="/sotuvchi/kirish"
          className="px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold"
        >
          {t("openWebsite")}
        </a>
      </div>
    );
  }

  return (
    <div className="noma-app-shell min-h-screen pb-24">
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onReady={handleScriptReady} />

      {/* Top Mini App Header */}
      <header className="sticky top-0 z-30 noma-glass-header px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <NomaLogo subtitle={t("sellerCabinetTitle")} />
          <div className="min-w-0 border-l border-slate-200/80 pl-2.5">
            <h1 className="max-w-[118px] truncate text-xs font-black text-primary">
              {store?.name || t("newStore")}
            </h1>
            <span className="text-[10px] font-medium text-slate-500">{t("miniApp")}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <LocaleSwitcher />
          <button
            type="button"
            onClick={loadData}
            className="noma-glass-control p-2 rounded-xl text-primary transition"
            title={t("refresh")}
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="max-w-lg mx-auto p-4 space-y-4">
        {/* TAB 1: STATISTIKA */}
        {tab === "stats" && (
          <div className="space-y-4 animate-in fade-in">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white p-4 rounded-2xl border border-border shadow-sm">
                <span className="text-[11px] text-muted-foreground block">{t("totalRevenue")}</span>
                <strong className="text-lg font-black text-primary mt-1 block">
                  {formatPrice(stats.totalRevenue)}
                </strong>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-border shadow-sm">
                <span className="text-[11px] text-muted-foreground block">{t("newOrders")}</span>
                <strong className="text-lg font-black text-accent-600 mt-1 block">
                  {stats.pendingOrders} ta
                </strong>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-border shadow-sm">
                <span className="text-[11px] text-muted-foreground block">{t("activeProductsCount")}</span>
                <strong className="text-lg font-black text-primary mt-1 block">
                  {stats.activeProducts} ta
                </strong>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-border shadow-sm">
                <span className="text-[11px] text-muted-foreground block">{t("lowStockCount")}</span>
                <strong className={`text-lg font-black mt-1 block ${stats.lowStockCount > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                  {stats.lowStockCount} ta
                </strong>
              </div>
            </div>

            {/* Line Charts */}
            {dailySeries.length > 0 && (
              <div className="space-y-3">
                <SimpleLineChart
                  title={t("orders")}
                  subtitle={t("lastSevenDays")}
                  data={dailySeries.map((d) => ({ label: d.label, value: d.orders }) as LineChartPoint)}
                  color="#7C3AED"
                />
                <SimpleLineChart
                  title={t("totalRevenue")}
                  subtitle={t("dailySales")}
                  data={dailySeries.map((d) => ({ label: d.label, value: d.revenue }) as LineChartPoint)}
                  color="#059669"
                  valueFormatter={(v) => formatPrice(v)}
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => setTab("add")}
              className="w-full py-4 px-5 rounded-2xl bg-primary text-white flex items-center justify-between shadow-sm"
            >
              <div className="text-left">
                <span className="text-xs font-medium text-white/70 flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5" /> Mahsulotlar
                </span>
                <strong className="text-sm font-black block mt-0.5">
                  {t("quickAddProduct")}
                </strong>
              </div>
              <PlusCircle className="w-6 h-6 text-white shrink-0" />
            </button>
          </div>
        )}

        {/* TAB 2: MAHSULOT QO'SHISH */}
        {tab === "add" && (
          <form onSubmit={handleQuickProductSubmit} className="bg-white p-4 rounded-2xl border border-border space-y-4 animate-in fade-in">
            <div className="flex items-center gap-2 border-b border-border pb-3">
              <Zap className="w-5 h-5 text-accent-600" />
              <div>
                <h2 className="text-sm font-black text-primary">{t("addProduct")}</h2>
                <p className="text-[11px] text-muted-foreground">{t("productEntryHint")}</p>
              </div>
            </div>

            {prodNotice && (
              <div className={`p-3 rounded-xl text-xs font-semibold ${prodNotice.startsWith("✅") ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-rose-50 text-rose-800 border border-rose-200"}`}>
                {prodNotice}
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-primary block mb-1">{t("productNameLabel")}</label>
              <input
                type="text"
                required
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                placeholder={t("productNamePlaceholder")}
                className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-primary block mb-1">{t("priceSoM")}</label>
                <input
                  type="number"
                  required
                  value={prodPrice}
                  onChange={(e) => setProdPrice(e.target.value)}
                  placeholder="185000"
                  className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-primary block mb-1">{t("departmentLabel")}</label>
                <select
                  value={prodCat}
                  onChange={(e) => {
                    const nextCatId = e.target.value;
                    setProdCat(nextCatId);
                    const catObj = categories.find((c) => c.id === nextCatId);
                    const szType = getCategorySizeType(catObj?.name, catObj?.slug);
                    if (szType === "shoes") setSelectedSizes(["40", "41", "42"]);
                    else if (szType === "accessories") setSelectedSizes(["Standart"]);
                    else setSelectedSizes(["M", "L"]);
                  }}
                  className="w-full px-3 py-2.5 border border-border rounded-xl text-xs bg-white"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-primary block mb-1">{t("targetAudience")}</label>
                <select
                  value={prodGender}
                  onChange={(e) => setProdGender(e.target.value as typeof prodGender)}
                  className="w-full px-3 py-2.5 border border-border rounded-xl text-xs bg-white"
                >
                  <option value="unisex">{t("everyone")}</option>
                  <option value="men">{t("men")}</option>
                  <option value="women">{t("women")}</option>
                  <option value="children">{t("children")}</option>
                  <option value="sport">{t("sport")}</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-primary block mb-1">{t("quantityPerSize")}</label>
                <input
                  type="number"
                  min={1}
                  value={stockPerSize}
                  onChange={(e) => setStockPerSize(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs"
                />
              </div>
            </div>

            {(() => {
              const activeCat = categories.find((c) => c.id === prodCat);
              const sizeType = getCategorySizeType(activeCat?.name, activeCat?.slug);
              const availableSizes =
                sizeType === "shoes"
                  ? SHOE_SIZES
                  : sizeType === "accessories"
                  ? ACCESSORY_SIZES
                  : CLOTHING_SIZES;
              const sizeLabel =
                sizeType === "shoes"
                  ? t("shoeSizesLabel")
                  : sizeType === "accessories"
                  ? t("accessorySizeType")
                 : t("clothingSizesLabel");

              return (
                <div>
                  <label className="text-xs font-bold text-primary block mb-1.5">{sizeLabel}</label>
                  <div className="flex flex-wrap gap-1.5">
                    {availableSizes.map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => toggleSize(sz)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                          selectedSizes.includes(sz)
                            ? "bg-primary text-white border-primary"
                            : "bg-zinc-50 text-muted-foreground border-border"
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div>
              <label className="text-xs font-bold text-primary block mb-1.5">{t("colorLabel")}</label>
              <div className="flex flex-wrap gap-2">
                {COLORS.map((col) => (
                  <button
                    key={col.name}
                    type="button"
                    onClick={() => setSelectedColor(col)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 ${
                      selectedColor.name === col.name
                        ? "border-accent-600 bg-accent-50 text-accent-800"
                        : "border-border bg-white"
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full border border-black/10" style={{ backgroundColor: col.hex }} />
                    <span>{col.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-primary block mb-1 inline-flex items-center gap-1.5"><ImagePlus className="w-3.5 h-3.5 text-muted-foreground" />{t("productImage")}</label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setProdImageFile(file);
                  if (file) {
                    const reader = new FileReader();
                    reader.onloadend = () => setProdImagePreview(reader.result as string);
                    reader.readAsDataURL(file);
                  } else {
                    setProdImagePreview(null);
                  }
                }}
                className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs bg-white file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-accent-100 file:text-accent-800"
              />
              {prodImagePreview && (
                <div className="mt-2 relative w-24 h-24 rounded-xl overflow-hidden border border-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={prodImagePreview} alt="Ko'rib chiqish" className="w-full h-full object-cover" />
                </div>
              )}
              {prodImageUploading && (
                <p className="text-[11px] text-accent-600 mt-1 font-semibold animate-pulse">{t("uploadImage")}</p>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-primary block mb-1">{t("shortDescription")}</label>
              <textarea
                rows={2}
                value={prodDesc}
                onChange={(e) => setProdDesc(e.target.value)}
                placeholder={t("fabricSizeHint")}
                className="w-full px-3.5 py-2 border border-border rounded-xl text-xs resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={prodSaving}
              className="w-full py-3.5 rounded-xl bg-accent-600 hover:bg-accent-700 text-white font-bold text-xs transition disabled:opacity-50"
            >
              {prodSaving ? t("saving") : t("publishNow")}
            </button>
          </form>
        )}

        {/* TAB: OMBOR / JONLI QOLDIQ */}
        {tab === "inventory" && (
          <div className="space-y-3 animate-in fade-in">
            <div className="flex items-center justify-between gap-2 px-1">
              <div>
                <h2 className="text-sm font-black text-primary">{t("stockAndInventory")} ({products.length})</h2>
                <span className="text-[10px] text-muted-foreground">{t("liveUpdates")}</span>
              </div>
              <Link
                href="/sotuvchi/mahsulotlar"
                className="noma-glass-control rounded-xl px-3 py-2 text-[10px] font-bold text-primary"
              >
                {t("editProducts")}
              </Link>
            </div>
            {products.length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-border text-center text-xs text-muted-foreground">
                {t("inventoryEmpty")}
              </div>
            ) : (
              products.map((p) => (
                <div key={p.id} className="bg-white p-4 rounded-2xl border border-border space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-xs font-black text-primary truncate">{p.name}</h3>
                      <p className="text-[11px] text-muted-foreground">
                        {formatPrice(p.discount_price ?? p.base_price)}
                      </p>
                    </div>
                  </div>
                  <div className="space-y-1.5 pt-1 border-t border-border/60">
                    {(p.variants || []).map((v) => (
                      <div key={v.id} className="flex items-center justify-between text-xs py-1">
                        <span className="font-semibold text-primary">
                          {v.size} • {v.color}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={stockSavingId === v.id || v.stock_quantity <= 0}
                            onClick={() => handleStockUpdate(v.id, v.stock_quantity - 1)}
                            className="w-7 h-7 rounded-lg bg-zinc-100 hover:bg-zinc-200 font-bold text-primary disabled:opacity-40"
                          >
                            -
                          </button>
                          <span className={`min-w-[36px] text-center font-black ${v.stock_quantity <= 2 ? "text-rose-600" : "text-primary"}`}>
                            {v.stock_quantity} ta
                          </span>
                          <button
                            type="button"
                            disabled={stockSavingId === v.id}
                            onClick={() => handleStockUpdate(v.id, v.stock_quantity + 1)}
                            className="w-7 h-7 rounded-lg bg-zinc-100 hover:bg-zinc-200 font-bold text-primary disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: BUYURTMALAR */}
        {tab === "orders" && (
          <div className="space-y-3 animate-in fade-in">
            <h2 className="text-sm font-black text-primary px-1">{t("recentOrders")} ({orders.length})</h2>
            {orderNotice && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                {orderNotice}
              </div>
            )}
            {orders.length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-border text-center text-xs text-muted-foreground">
                {t("noOrdersYet")}
              </div>
            ) : (
              orders.map((ord) => {
                const nextAction = NEXT_ORDER_ACTION[ord.status];
                const canCancel = ["accepted", "preparing", "ready"].includes(ord.status);
                return (
                  <div key={ord.id} className="bg-white p-4 rounded-2xl border border-border space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-primary">#{ord.order_number}</span>
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-zinc-100 text-primary uppercase">
                        {t(ORDER_STATUS_KEYS[ord.status] || "status")}
                      </span>
                    </div>
                    <div className="text-xs space-y-1 text-muted-foreground">
                      <p><strong className="text-primary">{ord.customer_name}</strong> • {ord.customer_phone}</p>
                      <p>{ord.delivery_city} · {ord.delivery_address}</p>
                      <p>
                        {ord.fulfillment_type === "pickup" ? t("pickupMethod") : t("deliveryMethod")}
                        {" · "}
                        {ord.payment_method === "card_on_delivery" ? t("cardPayment") : t("cashPayment")}
                      </p>
                      {ord.delivery_notes && (
                        <p>{t("noteLabel")} {ord.delivery_notes}</p>
                      )}
                    </div>
                    {ord.items && ord.items.length > 0 && (
                      <div className="border-t border-border pt-2 space-y-1.5">
                        {ord.items.map((item) => (
                          <div key={item.id} className="flex items-center justify-between gap-3 text-[11px]">
                            <span className="min-w-0 truncate text-muted-foreground">
                              {item.product_name} · {item.size} / {item.color} · {item.quantity} dona
                            </span>
                            <span className="shrink-0 font-semibold text-primary">
                              {formatPrice(item.total_price ?? item.unit_price * item.quantity)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="font-bold text-primary pt-1">{t("totalLabel")} {formatPrice(ord.total_amount)}</p>
                    {(ord.status === "pending" || (ord.status as string) === "new") && (
                      <div className="space-y-2 pt-1">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={statusSavingId === ord.id}
                            onClick={() => handleOrderStatus(ord.id, "accepted")}
                            className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
                          >
                            ✅ {t("acceptOrder")}
                          </button>
                          <button
                            type="button"
                            disabled={statusSavingId === ord.id}
                            onClick={() => setRejectingOrderId(rejectingOrderId === ord.id ? null : ord.id)}
                            className="flex-1 py-2 rounded-xl bg-rose-100 text-rose-700 text-xs font-bold disabled:opacity-50"
                          >
                            ❌ {t("rejectOrder")}
                          </button>
                        </div>
                        {rejectingOrderId === ord.id && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                            <span className="text-[11px] font-bold text-rose-900 block">{t("chooseRejectReason")}</span>
                            <div className="flex flex-wrap gap-1.5">
                              {[
                                t("rejectNoStock"),
                                t("rejectNoSize"),
                                t("rejectOutsideDelivery"),
                              ].map((reason) => (
                                <button
                                  key={reason}
                                  type="button"
                                  onClick={() => setRejectReason(reason)}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold border ${
                                    rejectReason === reason
                                      ? "bg-rose-600 text-white border-rose-600"
                                      : "bg-white text-rose-800 border-rose-200"
                                  }`}
                                >
                                  {reason}
                                </button>
                              ))}
                            </div>
                            <input
                              type="text"
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              placeholder={t("reasonPlaceholder")}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-rose-200 text-xs bg-white"
                            />
                            <button
                              type="button"
                              disabled={statusSavingId === ord.id || !rejectReason.trim()}
                              onClick={() => handleOrderStatus(ord.id, "rejected", rejectReason)}
                              className="w-full py-2 rounded-lg bg-rose-600 text-white text-xs font-bold disabled:opacity-50"
                            >
                              {t("confirmRejection")}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    {nextAction && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          disabled={statusSavingId === ord.id}
                          onClick={() => handleOrderStatus(ord.id, nextAction.status)}
                          className="flex-1 py-2 rounded-xl bg-accent-600 text-white text-xs font-bold disabled:opacity-50"
                        >
                          {statusSavingId === ord.id ? t("saving") : t(NEXT_ACTION_LABEL_KEYS[ord.status] || "orders")}
                        </button>
                        {canCancel && (
                          <button
                            type="button"
                            disabled={statusSavingId === ord.id}
                            onClick={() => handleOrderStatus(ord.id, "cancelled")}
                            className="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold disabled:opacity-50"
                          >
                            {t("cancelOrder")}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 4: DO'KON PROFILI */}
        {tab === "store" && (
          <form onSubmit={handleStoreUpdate} className="bg-white p-4 rounded-2xl border border-border space-y-4 animate-in fade-in">
            <h2 className="text-sm font-black text-primary border-b border-border pb-3">
              {t("storeAppearance")}
            </h2>

            {stNotice && (
              <div className={`p-3 rounded-xl text-xs font-semibold ${stNotice.startsWith("✅") ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-rose-50 text-rose-800 border border-rose-200"}`}>
                {stNotice}
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-primary block mb-1">{t("storeNameLabel")}</label>
              <input
                type="text"
                required
                value={stName}
                onChange={(e) => setStName(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-primary block mb-1">
                  <Phone className="w-3 h-3 inline mr-1" /> {t("contactPhone")}
                </label>
                <input
                  type="tel"
                  required
                  value={stPhone}
                  onChange={(e) => setStPhone(e.target.value)}
                  placeholder="+998901234567"
                  className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-primary block mb-1">
                  <Clock className="w-3 h-3 inline mr-1" /> {t("workingHours")}
                </label>
                <input
                  type="text"
                  value={stHours}
                  onChange={(e) => setStHours(e.target.value)}
                  placeholder="09:00 - 21:00"
                  className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-primary block mb-1">
                <MapPin className="w-3 h-3 inline mr-1" /> {t("addressLabel")}
              </label>
              <input
                type="text"
                required
                value={stAddress}
                onChange={(e) => setStAddress(e.target.value)}
                placeholder={t("storeAddressPlaceholder")}
                className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <label className="text-xs font-bold text-primary block">{t("storeLogo")}</label>
                <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-background p-3 text-center text-xs text-muted-foreground hover:border-primary/40">
                  {stLogo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={stLogo} alt="Do'kon logotipi" className="h-14 w-14 rounded-xl object-cover" />
                  ) : (
                    <StoreIcon className="h-7 w-7" />
                  )}
                  <span>{stAssetUploading === "logo" ? t("uploading") : t("chooseGallery")}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={stAssetUploading !== null}
                    onChange={(e) => { void handleStoreAssetChange(e.target.files?.[0], "logo"); e.target.value = ""; }}
                  />
                </label>
              </div>
              <div className="space-y-2">
                <label className="text-xs font-bold text-primary block">{t("storeBanner")}</label>
                <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-background p-3 text-center text-xs text-muted-foreground hover:border-primary/40">
                  {stBanner ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={stBanner} alt="Do'kon banneri" className="h-14 w-full rounded-xl object-cover" />
                  ) : (
                    <Boxes className="h-7 w-7" />
                  )}
                  <span>{stAssetUploading === "banner" ? t("uploading") : t("chooseGallery")}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={stAssetUploading !== null}
                    onChange={(e) => { void handleStoreAssetChange(e.target.files?.[0], "banner"); e.target.value = ""; }}
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-primary block mb-1">{t("aboutStore")}</label>
              <textarea
                rows={2}
                value={stDesc}
                onChange={(e) => setStDesc(e.target.value)}
                className="w-full px-3.5 py-2 border border-border rounded-xl text-xs resize-none"
              />
            </div>

            <div className="rounded-2xl border border-violet-200 bg-violet-50/70 p-3 space-y-2.5">
              <div>
                <h3 className="text-xs font-black text-primary">{t("cardTransferDetails")}</h3>
                <p className="mt-1 text-[10px] leading-relaxed text-slate-600">
                  {t("cardTransferNotice")}
                </p>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-primary block mb-1">{t("cardNumberLabel")}</label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={19}
                  value={stCardNumber}
                  onChange={(e) => setStCardNumber(e.target.value.replace(/[^0-9 ]/g, ""))}
                  placeholder="8600 0000 0000 0000"
                  className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-primary block mb-1">{t("cardHolderLabel")}</label>
                <input
                  type="text"
                  autoComplete="off"
                  maxLength={100}
                  value={stCardHolderName}
                  onChange={(e) => setStCardHolderName(e.target.value)}
                  placeholder="ALI VALIYEV"
                  className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={stSaving || stAssetUploading !== null}
              className="w-full py-3.5 rounded-xl bg-primary hover:bg-primary/90 text-white font-bold text-xs transition disabled:opacity-50"
            >
              {stSaving ? t("saving") : "💾 " + t("saveSettings")}
            </button>
          </form>
        )}

        {/* TAB 5: MUROJAAT / SHIKOYAT */}
        {tab === "support" && (
          <form onSubmit={handleSendComplaint} className="bg-white p-4 rounded-2xl border border-border space-y-4 animate-in fade-in">
            <div className="flex items-center gap-2 border-b border-border pb-3">
              <MessageSquareWarning className="w-5 h-5 text-amber-600" />
              <div>
                <h2 className="text-sm font-black text-primary">{t("supportTitle")}</h2>
                <p className="text-[11px] text-muted-foreground">{t("supportSubtitle")}</p>
              </div>
            </div>

            {compNotice && (
              <div className={`p-3 rounded-xl text-xs font-semibold ${compNotice.startsWith("✅") ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-rose-50 text-rose-800 border border-rose-200"}`}>
                {compNotice}
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-primary block mb-1">{t("topicLabel")}</label>
              <input
                type="text"
                required
                value={compSubject}
                onChange={(e) => setCompSubject(e.target.value)}
                placeholder={t("supportTopicPlaceholder")}
                className="w-full px-3.5 py-2.5 border border-border rounded-xl text-xs"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-primary block mb-1">{t("detailedTextLabel")}</label>
              <textarea
                rows={4}
                required
                value={compDesc}
                onChange={(e) => setCompDesc(e.target.value)}
                placeholder={t("supportDetailsPlaceholder")}
                className="w-full px-3.5 py-2 border border-border rounded-xl text-xs resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={compSaving}
              className="w-full py-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition disabled:opacity-50"
            >
              {compSaving ? t("submitting") : "📤 " + t("sendToAdmin")}
            </button>
          </form>
        )}
      </main>

      {/* Bottom Tab Bar */}
      <nav className="noma-glass-bottom-nav bottom-0 inset-x-0 z-40 px-1 pt-2 flex items-center justify-around">
        {[
          { id: "stats", icon: BarChart3, label: "analytics" },
          { id: "add", icon: PlusCircle, label: "addProduct" },
          { id: "inventory", icon: Boxes, label: "warehouse" },
          { id: "orders", icon: Package, label: "orders" },
          { id: "store", icon: StoreIcon, label: "myStore" },
          { id: "support", icon: AlertTriangle, label: "support" },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as TabType)}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-xl transition ${
                active ? "text-accent-600" : "text-muted-foreground"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-bold">{t(item.label as TranslationKey)}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
