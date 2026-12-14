"use client";

import { getTelegramMiniAppDestination } from "@/lib/telegram/mini-app-links";
import Link from "next/link";
import type { TranslationKey } from "@/lib/i18n";
import React, { useRef, useState, useCallback } from "react";
import Script from "next/script";
import {
  BarChart3,
  AlertTriangle,
  Store as StoreIcon,
  FileText,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  Ban,
  Users,
  ShoppingBag,
  Package,
  TrendingUp,
} from "lucide-react";
import { formatPrice } from "@/lib/utils";
import { NomaLogo } from "@/components/shared/noma-logo";
import { Loader2 } from "lucide-react";
import { authenticateTelegramMiniApp } from "@/lib/telegram/mini-app-auth";
import { SimpleLineChart, type LineChartPoint } from "@/components/shared/line-chart";
import { LocaleSwitcher } from "@/components/shared/locale-switcher";
import { useLocale } from "@/components/shared/locale-provider";

type AdminTab = "stats" | "complaints" | "stores" | "apps";

interface StoreItem {
  id: string;
  name: string;
  city: string;
  phone: string;
  category: string;
  status: "active" | "suspended";
  created_at: string;
}

interface ComplaintItem {
  id: string;
  reporter_role: string;
  reporter_name: string;
  reporter_phone: string;
  subject: string;
  description: string;
  status: string;
  created_at: string;
}

interface ApplicationItem {
  id: string;
  full_name: string;
  email: string;
  status: string;
  created_at: string;
}

interface DailySeries {
  date: string;
  label: string;
  orders: number;
  revenue: number;
  users: number;
}

interface RecentOrder {
  id: string;
  order_number: string;
  total_amount: number;
  status: string;
  created_at: string;
  customer_name: string;
}

export default function AdminMiniAppPage() {
  const initStartedRef = useRef(false);
  const [authStatus, setAuthStatus] = useState<"loading" | "ready" | "error" | "unavailable">("loading");
  const [authError, setAuthError] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>("stats");
  const { t } = useLocale();

  const [stats, setStats] = useState({
    usersCount: 0,
    activeStores: 0,
    suspendedStores: 0,
    productsCount: 0,
    ordersCount: 0,
    pendingOrders: 0,
    gmv: 0,
    pendingComplaints: 0,
    pendingApplications: 0,
  });
  const [dailySeries, setDailySeries] = useState<DailySeries[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [applications, setApplications] = useState<ApplicationItem[]>([]);

  const loadVersion = useRef(0);
  const loadData = useCallback(async () => {
    const version = ++loadVersion.current;
    try {
      const res = await fetch("/api/admin/mini-app", { cache: "no-store" });
      if (version !== loadVersion.current) return false;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          setAuthError("Faqat NOMA platformasi administratorlari kira oladi.");
          setAuthStatus("error");
          return false;
        }
        throw new Error("Ma'lumot yuklanmadi");
      }
      const data = await res.json();
      if (version !== loadVersion.current) return false;
      if (data.stats) setStats(data.stats);
      setDailySeries(data.dailySeries || []);
      setRecentOrders(data.recentOrders || []);
      setStores(data.stores || []);
      setComplaints(data.complaints || []);
      setApplications(data.applications || []);
      setAuthStatus("ready");
      return true;
    } catch (err: unknown) {
      if (version !== loadVersion.current) return false;
      setAuthError(err instanceof Error ? err.message : "Xatolik yuz berdi");
      setAuthStatus("unavailable");
      return false;
    }
  }, []);

  const initTelegram = useCallback(async () => {
    type TelegramWindow = Window & { Telegram?: { WebApp?: { initData: string; ready(): void; expand(): void } } };
    const tg = (window as TelegramWindow).Telegram?.WebApp;
    if (tg && tg.initData) {
      try {
        tg.ready();
        tg.expand();
      } catch {
        // Older WebViews can lack the optional viewport APIs.
      }
      const auth = await authenticateTelegramMiniApp("/api/auth/telegram-admin-webapp", tg.initData);
      if (!auth.ok) {
        setAuthError(auth.error || "Administrator tasdiqlanmadi.");
        setAuthStatus("error");
        return;
      }
    }
    const destination = getTelegramMiniAppDestination("admin", window.location.search);
    try {
      const response = await fetch("/api/auth/admin-factor", { cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        setAuthError("Faqat ruxsat berilgan administratorlar kira oladi.");
        setAuthStatus("error");
        return;
      }
      if (!response.ok) throw new Error();
      const factor = await response.json();
      if (factor.verified !== true) {
        window.location.replace("/admin/2fa?next=" + encodeURIComponent(destination || "/admin/tg"));
        return;
      }
    } catch {
      setAuthError("Tasdiqlash xizmatiga ulanib bo‘lmadi.");
      setAuthStatus("unavailable");
      return;
    }
    if (destination) {
      window.location.replace(destination);
      return;
    }
    await loadData();
  }, [loadData]);

  const handleScriptReady = useCallback(() => {
    if (initStartedRef.current) return;
    initStartedRef.current = true;
    void initTelegram();
  }, [initTelegram]);

  const actionLock = useRef(false);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");

  async function updateRecord(url: string, body: Record<string, string>) {
    if (actionLock.current) return;
    actionLock.current = true;
    ++loadVersion.current;
    setSaving(true);
    setActionError("");
    try {
      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Qaror saqlanmadi.");
      }
      await loadData();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Qaror saqlanmadi.");
    } finally {
      actionLock.current = false;
      setSaving(false);
    }
  }

  // Chart data from daily series
  const ordersChartData: LineChartPoint[] = dailySeries.map((d) => ({
    label: d.label,
    value: d.orders,
  }));
  const revenueChartData: LineChartPoint[] = dailySeries.map((d) => ({
    label: d.label,
    value: d.revenue,
  }));
  const usersChartData: LineChartPoint[] = dailySeries.map((d) => ({
    label: d.label,
    value: d.users,
  }));

  if (authStatus === "loading") {
    return (
      <div className="noma-app-shell min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-3">
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onReady={handleScriptReady} onError={handleScriptReady} />
        <Loader2 className="w-8 h-8 text-accent-600 animate-spin" />
        <p className="text-sm font-bold text-primary">{t("adminMiniLoading")}</p>
      </div>
    );
  }

  if (authStatus === "unavailable") {
    return (
      <main className="noma-app-shell min-h-screen grid place-content-center justify-items-center gap-4 p-6 text-center">
        <NomaLogo />
        <p role="alert" className="text-sm text-muted-foreground">{authError}</p>
        <button type="button" className="rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white"
          onClick={() => { setAuthStatus("loading"); void initTelegram(); }}>
          {t("retryRequest")}
        </button>
      </main>
    );
  }

  if (authStatus === "error") {
    return (
      <div className="noma-app-shell min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onReady={handleScriptReady} />
        <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-black text-primary">{t("accessDeniedTitle")}</h2>
        <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">{authError}</p>
        <div className="noma-glass-menu w-full max-w-sm p-4 text-left text-xs text-muted-foreground">
          Admin botini ruxsat berilgan Telegram hisobidan oching.
        </div>
        <a href="/admin/kirish" className="px-5 py-2.5 rounded-xl bg-primary text-white text-xs font-bold">
          Telegram orqali kirish
        </a>
      </div>
    );
  }

  return (
    <div className="noma-app-shell min-h-screen pb-24">
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onReady={handleScriptReady} />

      <header className="sticky top-0 z-30 noma-glass-dark px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <NomaLogo subtitle={t("adminPanelTitle")} dark />
          <div className="h-8 w-px shrink-0 bg-white/20" />
          <h1 className="text-sm font-black text-white">{t("adminControl")}</h1>
        </div>
        <div className="flex items-center gap-2">
          <LocaleSwitcher dark />
          <button
            type="button"
            aria-label={t("refresh")}
            disabled={saving}
            onClick={loadData}
            className="noma-glass-control p-2 rounded-xl text-white transition"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="max-w-lg mx-auto p-4 space-y-4">
        {actionError && <p role="alert" className="text-rose-700 text-xs">{actionError}</p>}
        {/* TAB 1: STATISTIKA */}
        {tab === "stats" && (
          <div className="space-y-3 animate-in fade-in">
            {/* GMV Hero Card */}
            <div className="bg-gradient-to-br from-primary to-accent-950 text-white p-5 rounded-2xl shadow-md">
              <span className="text-xs text-zinc-300">{t("gmv")}</span>
              <strong className="text-2xl font-black block mt-1">{formatPrice(stats.gmv)}</strong>
              <div className="flex gap-4 mt-2 text-[11px] text-zinc-400">
                <span>📦 {stats.ordersCount} {t("orderCount")}</span>
                <span>⏳ {stats.pendingOrders} {t("waiting")}</span>
              </div>
            </div>

            {/* Stat Cards */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white p-4 rounded-2xl border border-border shadow-sm">
                <div className="flex items-center gap-2 text-muted-foreground text-xs mb-1">
                  <Users className="w-4 h-4 text-accent-600" />
                  <span>{t("users")}</span>
                </div>
                <strong className="text-xl font-black text-primary">{stats.usersCount}</strong>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-border shadow-sm">
                <div className="flex items-center gap-2 text-muted-foreground text-xs mb-1">
                  <StoreIcon className="w-4 h-4 text-emerald-600" />
                  <span>{t("activeStoresCount")}</span>
                </div>
                <strong className="text-xl font-black text-primary">{stats.activeStores}</strong>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-border shadow-sm">
                <div className="flex items-center gap-2 text-muted-foreground text-xs mb-1">
                  <Package className="w-4 h-4 text-blue-600" />
                  <span>{t("totalProducts")}</span>
                </div>
                <strong className="text-xl font-black text-primary">{stats.productsCount}</strong>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-border shadow-sm">
                <div className="flex items-center gap-2 text-muted-foreground text-xs mb-1">
                  <ShoppingBag className="w-4 h-4 text-amber-600" />
                  <span>{t("orders")}</span>
                </div>
                <strong className="text-xl font-black text-primary">{stats.ordersCount}</strong>
              </div>
            </div>

            {/* Line Charts */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 px-1">
                <TrendingUp className="w-4 h-4 text-accent-600" />
                <h3 className="text-xs font-black text-primary">{t("lastSevenDaysStats")}</h3>
              </div>

              <SimpleLineChart
                title={t("orders")}
                subtitle={t("dailyOrders")}
                data={ordersChartData}
                color="#7C3AED"
              />

              <SimpleLineChart
                title={t("gmv")}
                subtitle={t("dailyRevenue")}
                data={revenueChartData}
                color="#059669"
                valueFormatter={(v) => formatPrice(v)}
              />

              <SimpleLineChart
                title={t("newUsers")}
                subtitle={t("dailySignups")}
                data={usersChartData}
                color="#2563EB"
              />
            </div>

            {/* Pending alerts */}
            {stats.pendingComplaints > 0 && (
              <button
                type="button"
                onClick={() => setTab("complaints")}
                className="w-full p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between text-rose-900"
              >
                <div className="flex items-center gap-2.5 text-xs font-bold">
                  <AlertTriangle className="w-5 h-5 text-rose-600" />
                  <span>{stats.pendingComplaints} {t("waitingComplaints")}</span>
                </div>
                <span className="text-xs font-black underline">{t("view")}</span>
              </button>
            )}

            {stats.pendingApplications > 0 && (
              <button
                type="button"
                onClick={() => setTab("apps")}
                className="w-full p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between text-amber-900"
              >
                <div className="flex items-center gap-2.5 text-xs font-bold">
                  <FileText className="w-5 h-5 text-amber-600" />
                  <span>{stats.pendingApplications} {t("waitingSellerApps")}</span>
                </div>
                <span className="text-xs font-black underline">{t("view")}</span>
              </button>
            )}

            <div className="flex flex-wrap gap-3 text-xs font-bold underline">
              <Link href="/admin">Admin paneli</Link>
              <Link href="/admin/ai-tolovlar">AI obuna to‘lovlari</Link>
              <Link href="/admin/qaytarish">Qaytarish</Link>
            </div>
            {/* Recent Orders */}
            {recentOrders.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-black text-primary px-1">{t("adminOrders")}</h3>
                {recentOrders.slice(0, 5).map((o) => (
                  <div key={o.id} className="bg-white p-3 rounded-xl border border-border flex items-center justify-between text-xs">
                    <div>
                      <span className="font-mono font-bold text-primary block">#{o.order_number}</span>
                      <span className="text-muted-foreground">{o.customer_name}</span>
                    </div>
                    <div className="text-right">
                      <span className="font-bold text-primary block">{formatPrice(o.total_amount)}</span>
                      <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                        o.status === "delivered" ? "bg-emerald-100 text-emerald-700" :
                        o.status === "new" || o.status === "pending" ? "bg-amber-100 text-amber-700" :
                        o.status === "cancelled" || o.status === "rejected" ? "bg-rose-100 text-rose-700" :
                        "bg-zinc-100 text-zinc-700"
                      }`}>{o.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: JALOBALAR */}
        {tab === "complaints" && (
          <div className="space-y-3 animate-in fade-in">
            <h2 className="text-sm font-black text-primary px-1">
              {t("complaintsTitle")} ({complaints.length})
            </h2>
            {complaints.length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-border text-center text-xs text-muted-foreground">
                {t("noComplaints")}
              </div>
            ) : (
              complaints.map((c) => (
                <div key={c.id} className="bg-white p-4 rounded-2xl border border-border space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-primary">{c.subject}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        c.status === "resolved"
                          ? "bg-emerald-100 text-emerald-700"
                          : c.status === "investigating"
                          ? "bg-amber-100 text-amber-700"
                          : "bg-rose-100 text-rose-700"
                      }`}
                    >
                      {c.status === "resolved" ? t("resolvedStatus") : c.status === "investigating" ? t("investigatingStatus") : t("pendingStatus")}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-700 leading-relaxed">{c.description}</p>
                  <div className="text-[11px] text-muted-foreground">
                    <strong>{c.reporter_name}</strong> ({c.reporter_role}) • {c.reporter_phone || t("noPhone")}
                  </div>
                  {c.status !== "resolved" && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={saving || c.status === "investigating"}
                        onClick={() => updateRecord("/api/complaints", { id: c.id, status: "investigating" })}
                        className="flex-1 py-2 rounded-xl bg-amber-100 text-amber-800 text-xs font-bold"
                      >
                        🔍 {t("reviewComplaint")}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => updateRecord("/api/complaints", { id: c.id, status: "resolved" })}
                        className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                      >
                        ✅ {t("resolved")}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: DO'KONLAR */}
        {tab === "stores" && (
          <div className="space-y-3 animate-in fade-in">
            <h2 className="text-sm font-black text-primary px-1">{t("allStores")} ({stores.length})</h2>
            <Link href="/admin?tab=stores" className="text-xs font-bold underline">Do‘konlarni tasdiqlash</Link>
            {stores.map((st) => (
              <div key={st.id} className="bg-white p-4 rounded-2xl border border-border flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-black text-primary">{st.name}</h3>
                  <p className="text-[11px] text-muted-foreground">
                    {st.category} • {st.phone}
                  </p>
                  <span
                    className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      st.status === "active"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-rose-100 text-rose-700"
                    }`}
                  >
                    {st.status === "active" ? t("activeStatus") : t("suspendedStatus")}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => updateRecord("/api/admin/stores", { store_id: st.id, status: st.status === "active" ? "suspended" : "active" })}
                  className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1 ${
                    st.status === "active"
                      ? "bg-rose-50 text-rose-700 border border-rose-200"
                      : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  }`}
                >
                  {st.status === "active" ? (
                    <>
                      <Ban className="w-3.5 h-3.5" />
                      <span>{t("suspendStore")}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{t("enableStore")}</span>
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* TAB 4: ARIZALAR */}
        {tab === "apps" && (
          <div className="space-y-3 animate-in fade-in">
            <h2 className="text-sm font-black text-primary px-1">{t("sellerApplications")} ({applications.length})</h2>
            <Link href="/admin?tab=applications" className="text-xs font-bold underline">Taklif kodlarini boshqarish</Link>
            {applications.length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-border text-center text-xs text-muted-foreground">
                {t("noApplications")}
              </div>
            ) : (
              applications.map((app) => (
                <div key={app.id} className="bg-white p-4 rounded-2xl border border-border space-y-1">
                  <div className="flex items-center justify-between">
                    <strong className="text-xs text-primary">{app.full_name}</strong>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-zinc-100">
                      {app.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{app.email}</p>
                </div>
              ))
            )}
          </div>
        )}
      </main>

      <nav className="noma-glass-bottom-nav bottom-0 inset-x-0 z-40 px-2 pt-2 flex items-center justify-around">
        {[
          { id: "stats", icon: BarChart3, label: "analytics" },
          { id: "complaints", icon: AlertTriangle, label: "complaints" },
          { id: "stores", icon: StoreIcon, label: "stores" },
          { id: "apps", icon: FileText, label: "applications" },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as AdminTab)}
              className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl transition ${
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
