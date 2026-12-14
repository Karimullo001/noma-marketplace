"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Shield,
  Store as StoreIcon,
  KeyRound,
  Package,
  ShoppingBag,
  Users,
  Layers,
  TrendingUp,
  LogOut,
  RefreshCw,
  Ban,
  CheckCircle2,
  Trash2,
  Plus,
  FileText,
  AlertCircle,
} from "lucide-react";
import { NomaLogo } from "@/components/shared/noma-logo";
import { createClient } from "@/lib/supabase/client";
import { formatDateTashkent, formatPrice, ORDER_STATUS_UZ, slugify } from "@/lib/utils";
import type { Category, Order, Product, Profile, SellerApplication, SellerInvitationCode, Store } from "@/types/database";
import { LocaleSwitcher } from "@/components/shared/locale-switcher";
import { useLocale } from "@/components/shared/locale-provider";

import type { RevenueDay } from "@/lib/commerce/weekly-revenue";

interface AuditLogRow {
  id: string;
  actor_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  created_at: string;
}

interface AdminDashboardProps {
  initialTab?: "analytics" | "applications" | "stores" | "products";
  adminEmail: string;
  revenueDays: RevenueDay[];
  applications: (SellerApplication & { codes?: SellerInvitationCode[] })[];
  stores: (Store & { owner?: Pick<Profile, "full_name" | "phone" | "email" | "telegram_username"> | null })[];
  products: Product[];
  customers: Profile[];
  orders: Order[];
  categories: Category[];
  auditLogs: AuditLogRow[];
}

export function AdminDashboardClient({
  initialTab = "analytics",
  adminEmail,
  revenueDays,
  applications,
  stores,
  products,
  customers,
  orders,
  categories,
  auditLogs,
}: AdminDashboardProps) {
  const router = useRouter();
  const { t } = useLocale();
  const [tab, setTab] = useState<
    "analytics" | "applications" | "stores" | "products" | "customers" | "orders" | "categories" | "logs"
  >(initialTab);

  const [openedStore, setOpenedStore] = useState<string | null>(null);
  const actionLock = useRef(false);
  const categorySlug = useRef("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Order filters
  const [orderStoreFilter, setOrderStoreFilter] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("");
  const [orderCustomerFilter, setOrderCustomerFilter] = useState("");

  // Category creation
  const [catName, setCatName] = useState("");
  const [catParentId, setCatParentId] = useState("");

  const handleLogout = async () => {
    const supabase = createClient();
    if (supabase) await supabase.auth.signOut();
    router.push("/admin/kirish");
    router.refresh();
  };

  const runAction = async (url: string, method: string, body?: unknown) => {
    if (actionLock.current) return false;
    if ((method === "DELETE" || (body && typeof body === "object" && "action" in body && body.action === "delete"))
        && !window.confirm("O‘chirishni tasdiqlaysizmi?")) return false;
    actionLock.current = true;
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Amal bajarilmadi.");
        return false;
      }
      if (data.message) setFeedback(data.message);
      router.refresh();
      return true;
    } catch {
      setError("Server bilan bog'lanishda xatolik.");
      return false;
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  };

  // Real analytics calculations
  const gmv = orders
    .filter((o) => !["cancelled", "rejected"].includes(o.status))
    .reduce((s, o) => s + Number(o.total_amount), 0);
  const completedOrders = orders.filter((o) => o.status === "delivered").length;
  const cancelledOrders = orders.filter((o) => o.status === "cancelled" || o.status === "rejected").length;
  const activeStores = stores.filter((s) => s.status === "active").length;

  const filteredOrders = orders.filter((o) => {
    if (orderStoreFilter && o.store_id !== orderStoreFilter) return false;
    if (orderStatusFilter && o.status !== orderStatusFilter) return false;
    if (
      orderCustomerFilter &&
      !o.customer_name.toLowerCase().includes(orderCustomerFilter.toLowerCase()) &&
      !o.customer_phone.includes(orderCustomerFilter)
    ) {
      return false;
    }
    return true;
  });

  const navigationItems = [
    { id: "analytics", label: "analytics", mobileLabel: "analytics", detail: "Umumiy ko'rsatkichlar", icon: TrendingUp },
    { id: "applications", label: "applications", mobileLabel: "applications", detail: "Yangi hamkorlarni tekshirish", icon: KeyRound, count: applications.length },
    { id: "stores", label: "stores", mobileLabel: "stores", detail: "Savdo nuqtalari boshqaruvi", icon: StoreIcon, count: stores.length },
    { id: "products", label: "products", mobileLabel: "products", detail: "Katalog va faollik nazorati", icon: Package, count: products.length },
    { id: "customers", label: "customers", mobileLabel: "customers", detail: "Foydalanuvchilar boshqaruvi", icon: Users, count: customers.length },
    { id: "orders", label: "orders", mobileLabel: "orders", detail: "Buyurtmalar va holatlar", icon: ShoppingBag, count: orders.length },
    { id: "categories", label: "categories", mobileLabel: "categories", detail: "Katalog tuzilmasi", icon: Layers, count: categories.length },
    { id: "logs", label: "auditLog", mobileLabel: "auditLog", detail: "Administrator harakatlari", icon: FileText },
  ] as const;

  const maxDailyRevenue = Math.max(1, ...revenueDays.map((day) => day.total));
  const revenuePoints = revenueDays.map((day, index) => ({
    ...day,
    x: 26 + (index / 6) * 628,
    y: 122 - (day.total / maxDailyRevenue) * 88,
  }));
  const revenueLinePath = revenuePoints
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");
  const revenueAreaPath = `${revenueLinePath} L 654 132 L 26 132 Z`;

  return (
    <div className="noma-admin-shell min-h-screen flex flex-col">
      <header className="noma-admin-topbar sticky top-0 z-40">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 h-[76px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <NomaLogo subtitle="Admin" dark />
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.07] border border-white/10 text-[11px] text-white/65 max-w-[250px] truncate">
              <Shield className="w-3.5 h-3.5 text-white/65 shrink-0" /> {adminEmail}
            </span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <LocaleSwitcher dark />
            <Link href="/xaridor" className="noma-admin-utility-link text-xs font-medium">
              {t("goToMarket")}
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="noma-admin-logout px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" /> Chiqish
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-[1600px] w-full mx-auto flex-1 grid grid-cols-1 lg:grid-cols-[250px_minmax(0,1fr)] gap-4 lg:gap-6 p-3 sm:p-5 lg:p-6">
        <aside className="noma-admin-sidebar hidden lg:flex flex-col rounded-3xl p-4 h-[calc(100vh-8.5rem)] sticky top-24">
          <div className="px-3 pt-2 pb-4">
            <span className="text-xs font-medium text-white/60">{t("workspace")}</span>
            <h2 className="text-sm font-bold text-white mt-1">{t("platformManagement")}</h2>
            <p className="text-[11px] text-white/40 mt-1">Namangan • NOMA Market</p>
          </div>
          <nav aria-label="Admin bo'limlari" className="flex-1 space-y-1.5">
            {navigationItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as typeof tab)}
                  aria-current={active ? "page" : undefined}
                  className={`noma-admin-nav-item w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left transition ${active ? "is-active" : ""}`}
                >
                  <span className="noma-admin-nav-icon w-9 h-9 rounded-xl flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold truncate">{t(item.label)}</span>
                    <span className="block text-[10px] text-white/40 truncate mt-0.5">{item.detail}</span>
                  </span>
                  {"count" in item && (
                    <span className="text-[10px] font-bold tabular-nums text-white/55">{item.count}</span>
                  )}
                </button>
              );
            })}
          </nav>
          <div className="noma-admin-profile mt-5 p-3 rounded-2xl flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-white/[0.08] border border-white/10 text-white text-xs font-black flex items-center justify-center">N</div>
            <div className="min-w-0">
              <span className="block text-xs font-semibold text-white">NOMA Admin</span>
              <span className="block text-[10px] text-white/45 truncate">Himoyalangan sessiya</span>
            </div>
            <span className="ml-auto w-2 h-2 rounded-full bg-emerald-400" />
          </div>
        </aside>

        <div className="min-w-0 space-y-4">
          <nav aria-label="Admin bo'limlari" className="noma-admin-mobile-nav lg:hidden flex items-center gap-1.5 overflow-x-auto p-1.5 rounded-2xl">
            {navigationItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as typeof tab)}
                  aria-current={active ? "page" : undefined}
                  className={`noma-admin-mobile-tab shrink-0 inline-flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${active ? "is-active" : ""}`}
                >
                  <Icon className="w-4 h-4" />
                  {t(item.mobileLabel)}
                  {"count" in item && <span className="text-[10px] opacity-65">{item.count}</span>}
                </button>
              );
            })}
          </nav>
      <main className="noma-admin-main min-w-0 p-1 sm:p-2 space-y-6">
        {tab === "analytics" && <div className="flex flex-wrap gap-3 text-xs font-medium underline">
          <Link href="/admin/ai-tolovlar">AI obuna to‘lovlari</Link>
          <Link href="/admin/qaytarish">Qaytarish</Link>
          <Link href="/admin/monitoring">Tizim monitoringi</Link>
          <Link href="/admin/tg">Mini App</Link>
        </div>}
        {feedback && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {tab === "analytics" && (
          <div className="space-y-5">
            <div className="noma-admin-metrics grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
              <MetricCard label="Jami GMV" value={formatPrice(gmv)} />
              <MetricCard label="Faol / Jami do'konlar" value={`${activeStores} / ${stores.length}`} />
              <MetricCard label="Xaridorlar" value={`${customers.length} ta`} />
              <MetricCard label="Mahsulotlar" value={`${products.length} ta`} />
              <MetricCard label="Jami buyurtmalar" value={`${orders.length} ta`} />
              <MetricCard label="Yetkazilgan" value={`${completedOrders} ta`} />
              <MetricCard label="Bekor / Rad etilgan" value={`${cancelledOrders} ta`} />
              <MetricCard label="Sotuvchi arizalari" value={`${applications.length} ta`} />
            </div>

            <section className="noma-admin-chart rounded-3xl p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div>
                  <span className="text-xs font-medium text-white/60">Savdo dinamikasi</span>
                  <h2 className="text-base sm:text-lg font-bold text-white mt-1">So&apos;nggi 7 kunlik buyurtmalar summasi</h2>
                  <p className="text-[11px] text-white/45 mt-1">Bekor qilingan va rad etilgan buyurtmalar hisobga olinmagan</p>
                </div>
                <div className="text-right">
                  <span className="block text-[10px] text-white/45">7 kunlik jami</span>
                  <strong className="block text-lg font-black text-white tabular-nums mt-0.5">
                    {formatPrice(revenueDays.reduce((sum, day) => sum + day.total, 0))}
                  </strong>
                </div>
              </div>
              <div className="w-full overflow-hidden">
                <svg viewBox="0 0 680 150" role="img" aria-label="So'nggi yetti kunlik real buyurtmalar summasi grafigi" className="w-full h-auto min-h-[130px]">
                  <defs>
                    <linearGradient id="nomaRevenueFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#67E8F9" stopOpacity="0.3" />
                      <stop offset="100%" stopColor="#67E8F9" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  {[34, 78, 122].map((y) => (
                    <line key={y} x1="26" y1={y} x2="654" y2={y} stroke="rgba(255,255,255,.09)" strokeDasharray="4 6" />
                  ))}
                  <path d={revenueAreaPath} fill="url(#nomaRevenueFill)" />
                  <path d={revenueLinePath} fill="none" stroke="#67E8F9" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  {revenuePoints.map((point) => (
                    <g key={point.key}>
                      <circle cx={point.x} cy={point.y} r="4" fill="#E0FBFF" stroke="#38BDF8" strokeWidth="2" />
                      <text x={point.x} y="148" textAnchor="middle" fontSize="10" fill="rgba(255,255,255,.48)">{point.label}</text>
                    </g>
                  ))}
                </svg>
              </div>
              {orders.length === 0 && (
                <p className="text-[11px] text-white/45 mt-2">Hozircha buyurtmalar yo&apos;q. Grafik buyurtmalar tushishi bilan yangilanadi.</p>
              )}
            </section>
          </div>
        )}

        {tab === "applications" && (
          <div className="bg-white rounded-2xl border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase text-[10px]">
                  <tr>
                    <th className="py-3 px-4">Ariza beruvchi</th>
                    <th className="py-3 px-4">Sana</th>
                    <th className="py-3 px-4">Kod prefiksi & holat</th>
                    <th className="py-3 px-4 text-right">Amallar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {applications.map((app) => {
                    const latestCode = app.codes?.[0];
                    return (
                      <tr key={app.id}>
                        <td className="py-3 px-4">
                          <div className="font-bold text-primary">{app.full_name}</div>
                          <div className="text-muted-foreground">{app.email}</div>
                        </td>
                        <td className="py-3 px-4 text-muted-foreground">
                          {formatDateTashkent(app.created_at)}
                        </td>
                        <td className="py-3 px-4">
                          {latestCode ? (
                            <div className="space-y-0.5">
                              <span className="font-mono font-bold">{latestCode.code_prefix}</span>
                              <div className="text-[11px] text-muted-foreground">
                                {latestCode.is_used
                                  ? "Ishlatilgan"
                                  : latestCode.is_revoked
                                  ? "Bekor qilingan"
                                  : `Muddati: ${formatDateTashkent(latestCode.expires_at)}`}
                              </div>
                            </div>
                          ) : (
                            <span>—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right space-x-2">
                          <button
                            type="button"
                            disabled={busy || app.status === "approved"}
                            onClick={() =>
                              runAction("/api/admin/applications", "POST", {
                                action: "regenerate_code",
                                application_id: app.id,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-accent text-white font-semibold inline-flex items-center gap-1"
                          >
                            <RefreshCw className="w-3 h-3" /> Qayta yaratish (Telegram)
                          </button>
                          {latestCode && !latestCode.is_used && !latestCode.is_revoked && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction("/api/admin/applications", "POST", {
                                  action: "revoke_code",
                                  application_id: app.id,
                                })
                              }
                              className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-semibold"
                            >
                              Bekor qilish
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "stores" && (
          <div className="bg-white rounded-2xl border border-border overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase text-[10px]">
                <tr>
                  <th className="py-3 px-4">Do&apos;kon</th>
                  <th className="py-3 px-4">Manzil / Telefon</th>
                  <th className="py-3 px-4">Holat</th>
                  <th className="py-3 px-4">Tekshiruv</th>
                  <th className="py-3 px-4 text-right">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {stores.map((s) => (
                  <React.Fragment key={s.id}>
                  <tr className="store-contact-row" onClick={() => setOpenedStore(openedStore === s.id ? null : s.id)}>
                    <td className="py-3 px-4 font-bold text-primary"><button type="button" className="text-left underline underline-offset-4" aria-expanded={openedStore === s.id}>{s.name}</button></td>
                    <td className="py-3 px-4 text-muted-foreground">
                      {s.city}, {s.address} • {s.phone}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          s.status === "active"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {s.status === "active" ? "Faol" : "To'xtatilgan"}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className={s.verification_status === "approved" ? "px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700" : "px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700"}>
                        {s.verification_status === "approved" ? "Tasdiqlangan" : s.verification_status === "rejected" ? "Rad etilgan" : "Kutilmoqda"}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2" onClick={(e) => e.stopPropagation()}>
                      {s.verification_status !== "approved" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runAction("/api/admin/stores", "PATCH", { store_id: s.id, verification_status: "approved" })}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                        >
                          Tasdiqlash
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction("/api/admin/stores", "PATCH", {
                            store_id: s.id,
                            status: s.status === "active" ? "suspended" : "active",
                          })
                        }
                        className={s.status === "active" ? "px-3 py-1.5 rounded-lg font-bold bg-rose-50 text-rose-700 border border-rose-200" : "px-3 py-1.5 rounded-lg font-bold bg-emerald-600 text-white"}
                      >
                        {s.status === "active" ? "To'xtatish" : "Qayta faollashtirish"}
                      </button>
                    </td>
                  </tr>
                  {openedStore === s.id && <tr><td colSpan={5} className="p-4">
                    <StoreContact owner={s.owner} storePhone={s.phone} />
                  </td></tr>}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "products" && (
          <div className="bg-white rounded-2xl border border-border overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase text-[10px]">
                <tr>
                  <th className="py-3 px-4">Mahsulot</th>
                  <th className="py-3 px-4">Do&apos;kon</th>
                  <th className="py-3 px-4">Narx</th>
                  <th className="py-3 px-4">Holat</th>
                  <th className="py-3 px-4 text-right">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-bold text-primary">{p.name}</td>
                    <td className="py-3 px-4 text-muted-foreground">{p.store?.name}</td>
                    <td className="py-3 px-4 font-bold">{formatPrice(p.discount_price ?? p.base_price)}</td>
                    <td className="py-3 px-4">
                      <span className={p.moderation_status === "pending" || p.hidden_due_to_reports || p.is_archived || !p.is_active ? "px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700" : "px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700"}>
                        {p.moderation_status === "pending" ? "Tasdiq kutilmoqda" : p.hidden_due_to_reports ? "Shikoyat sabab yashirilgan" : p.is_archived ? "Arxivda" : p.is_active ? "Faol" : "Yashirilgan"}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction("/api/admin/products", "PATCH", {
                            product_id: p.id,
                            action: p.is_active && p.moderation_status !== "pending" ? "deactivate" : "activate",
                          })
                        }
                        className="px-2.5 py-1 rounded-lg border border-border font-semibold"
                      >
                        {p.moderation_status === "pending" ? "Tasdiqlash" : p.is_active ? "Yashirish" : "Ko'rsatish"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction("/api/admin/products", "PATCH", {
                            product_id: p.id,
                            action: "delete",
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold"
                      >
                        O&apos;chirish
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "customers" && (
          <div className="bg-white rounded-2xl border border-border overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase text-[10px]">
                <tr>
                  <th className="py-3 px-4">Foydalanuvchi</th>
                  <th className="py-3 px-4">Aloqa</th>
                  <th className="py-3 px-4">Holat</th>
                  <th className="py-3 px-4 text-right">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-bold text-primary">{c.full_name}</td>
                    <td className="py-3 px-4 text-muted-foreground">{c.phone || c.email}</td>
                    <td className="py-3 px-4">
                      {c.is_suspended ? (
                        <span className="text-rose-600 font-bold">Bloklangan</span>
                      ) : (
                        <span className="text-emerald-700 font-bold">Faol</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction("/api/admin/customers", "PATCH", {
                            user_id: c.id,
                            is_suspended: !c.is_suspended,
                          })
                        }
                        className="px-3 py-1 rounded-lg border border-border font-semibold inline-flex items-center gap-1"
                      >
                        <Ban className="w-3 h-3" />
                        {c.is_suspended ? "Blokdan chiqarish" : "Bloklash"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "orders" && (
          <div className="space-y-4">
            <div className="bg-white p-4 rounded-2xl border border-border grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <select
                value={orderStoreFilter}
                onChange={(e) => setOrderStoreFilter(e.target.value)}
                className="h-9 rounded-lg border border-border px-2.5 bg-background"
              >
                <option value="">Barcha do&apos;konlar</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <select
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value)}
                className="h-9 rounded-lg border border-border px-2.5 bg-background"
              >
                <option value="">Barcha holatlar</option>
                {Object.entries(ORDER_STATUS_UZ).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <input
                type="text"
                value={orderCustomerFilter}
                onChange={(e) => setOrderCustomerFilter(e.target.value)}
                placeholder="Xaridor ismi yoki telefoni..."
                className="h-9 rounded-lg border border-border px-3 bg-background"
              />
            </div>

            <div className="bg-white rounded-2xl border border-border overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase text-[10px]">
                  <tr>
                    <th className="py-3 px-4">№</th>
                    <th className="py-3 px-4">Do&apos;kon</th>
                    <th className="py-3 px-4">Xaridor</th>
                    <th className="py-3 px-4">Summa</th>
                    <th className="py-3 px-4">Holat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="py-3 px-4 font-mono font-bold text-primary">{o.order_number}</td>
                      <td className="py-3 px-4">{o.store?.name}</td>
                      <td className="py-3 px-4">{o.customer_name} ({o.customer_phone})</td>
                      <td className="py-3 px-4 font-bold">{formatPrice(o.total_amount)}</td>
                      <td className="py-3 px-4 font-semibold text-accent">{ORDER_STATUS_UZ[o.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "categories" && (
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!categorySlug.current) categorySlug.current = (slugify(catName) || "kategoriya") + "-" + crypto.randomUUID().slice(0, 8);
                const saved = await runAction("/api/admin/categories", "POST", {
                  name: catName,
                  slug: categorySlug.current,
                  parent_id: catParentId || null,
                });
                if (saved) {
                  setCatName("");
                  categorySlug.current = "";
                }
              }}
              className="bg-white p-4 rounded-2xl border border-border flex flex-wrap gap-3 items-end text-xs"
            >
              <div className="flex-1 min-w-[200px]">
                <label className="font-bold block mb-1">Bo&apos;lim nomi</label>
                <input
                  type="text"
                  required
                  value={catName}
                  disabled={busy}
                  onChange={(e) => { categorySlug.current = ""; setCatName(e.target.value); }}
                  placeholder="Masalan: Qishki kurtkalar"
                  className="w-full h-9 rounded-lg border border-border px-3 bg-background"
                />
              </div>
              <div className="min-w-[180px]">
                <label className="font-bold block mb-1">Ota bo&apos;lim (ixtiyoriy)</label>
                <select
                  value={catParentId}
                  disabled={busy}
                  onChange={(e) => { categorySlug.current = ""; setCatParentId(e.target.value); }}
                  className="w-full h-9 rounded-lg border border-border px-2.5 bg-background"
                >
                  <option value="">Asosiy bo&apos;lim</option>
                  {categories.filter((c) => !c.parent_id).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="h-9 px-4 rounded-lg bg-accent text-white font-bold inline-flex items-center gap-1"
              >
                <Plus className="w-4 h-4" /> Qo&apos;shish
              </button>
            </form>

            <div className="bg-white rounded-2xl border border-border divide-y divide-border text-xs">
              {categories.map((c) => (
                <div key={c.id} className="p-3.5 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-primary">
                      {c.parent_id ? `↳ ${c.name}` : c.name}
                    </span>
                    <span className="text-muted-foreground ml-2 font-mono">/{c.slug}</span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`${c.name} bo‘limini o‘chirish`}
                    onClick={() => runAction(`/api/admin/categories?id=${c.id}`, "DELETE")}
                    className="text-muted-foreground hover:text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "logs" && (
          <div className="bg-white rounded-2xl border border-border overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase text-[10px]">
                <tr>
                  <th className="py-3 px-4">Vaqt</th>
                  <th className="py-3 px-4">Administrator</th>
                  <th className="py-3 px-4">Harakat</th>
                  <th className="py-3 px-4">Obyekt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 text-muted-foreground">{formatDateTashkent(log.created_at)}</td>
                    <td className="py-2.5 px-4">{log.actor_email || "—"}</td>
                    <td className="py-2.5 px-4 font-mono font-bold text-primary">{log.action}</td>
                    <td className="py-2.5 px-4 text-muted-foreground">{log.entity_type} ({log.entity_id})</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
        </div>
      </div>
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white border border-border">
      <span className="text-xs text-muted-foreground font-semibold block">{label}</span>
      <span className="text-lg sm:text-xl font-black text-primary mt-1 block">{value}</span>
    </div>
  );
}

function StoreContact({ owner, storePhone }: {
  owner?: Pick<Profile, "full_name" | "phone" | "email" | "telegram_username"> | null;
  storePhone: string;
}) {
  const { locale } = useLocale();
  const labels = {
    uz: ["Do‘kon boshqaruvchisi", "Ism kiritilmagan", "Sotuvchi bilan bog‘lanish", "Qo‘ng‘iroq", "E-pochta", "Aloqa ma’lumoti kiritilmagan"],
    ru: ["Владелец магазина", "Имя не указано", "Связаться с продавцом", "Позвонить", "Почта", "Контакты не указаны"],
    en: ["Store manager", "Name unavailable", "Contact the seller", "Call", "Email", "No contact details provided"],
  }[locale];
  const phone = [owner?.phone, storePhone].map((v) => v?.replace(/[ ()-]/g, "")).find((v) => v && /^\+?\d{7,15}$/.test(v));
  const username = owner?.telegram_username?.replace(/^@/, "");
  const telegram = username && /^[a-zA-Z0-9_]{5,32}$/.test(username) ? username : null;
  const email = owner?.email && /^[^\s@?]+@[^\s@?]+\.[^\s@?]+$/.test(owner.email) ? owner.email : null;
  return <section className="store-contact">
    <p>{labels[0]}</p><h3>{owner?.full_name || labels[1]}</h3>
    <p>{labels[2]}</p><div>
      {phone && <a href={`tel:${phone}`}>{labels[3]} · {phone}</a>}
      {telegram && <a href={`https://t.me/${telegram}`} target="_blank" rel="noreferrer">Telegram</a>}
      {email && <a href={`mailto:${email}`}>{labels[4]} · {email}</a>}
      {!phone && !telegram && !email && <span>{labels[5]}</span>}
    </div>
  </section>;
}
