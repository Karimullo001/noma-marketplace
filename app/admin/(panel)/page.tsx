import { STORE_SAFE_COLUMNS } from "@/lib/payments/store-safe-columns";
import React from "react";
import { cookies } from "next/headers";
import { parseLocale } from "@/lib/i18n";
import { getWeeklyRevenue } from "@/lib/commerce/weekly-revenue";
import { requireAdmin } from "@/lib/auth/guards";
import { redirect } from "next/navigation";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AdminDashboardClient } from "@/components/admin/admin-dashboard-client";
import type { Category, Order, Product, Profile, SellerApplication, SellerInvitationCode, Store } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function AdminPage({ searchParams }: { searchParams?: { tab?: string } } = {}) {
  const access = await requireAdmin();
  if (!access.ok) redirect("/admin/kirish?error=forbidden");

  const adminClient = createAdminSupabaseClient();
  if (!adminClient) {
    return (
      <div className="p-10 text-center text-sm">
        SUPABASE_SERVICE_ROLE_KEY sozlanmagan. Admin paneli server kalitisiz ishlamaydi.
      </div>
    );
  }

  const [
    { data: apps },
    { data: codes },
    { data: stores },
    { data: products },
    { data: customers },
    { data: orders },
    { data: categories },
    { data: logs },
  ] = await Promise.all([
    adminClient.from("seller_applications").select("*").order("created_at", { ascending: false }),
    adminClient.from("seller_invitation_codes").select("application_id,code_prefix,is_used,is_revoked,expires_at,created_at").order("created_at", { ascending: false }),
    adminClient.from("stores").select(`${STORE_SAFE_COLUMNS}, owner:profiles!stores_seller_id_fkey(full_name,phone,email,telegram_username)`).order("created_at", { ascending: false }),
    adminClient.from("products").select("*, store:stores(name)").order("created_at", { ascending: false }),
    adminClient.from("profiles").select("*").eq("role", "customer").order("created_at", { ascending: false }),
    adminClient.from("orders").select("*, store:stores(name)").order("created_at", { ascending: false }),
    adminClient.from("categories").select("*").order("display_order"),
    adminClient.from("audit_logs").select("id,actor_email,action,entity_type,entity_id,created_at").order("created_at", { ascending: false }).limit(50),
  ]);

  const codeRows = (codes as SellerInvitationCode[]) || [];
  const appsWithCodes = ((apps as SellerApplication[]) || []).map((a) => ({
    ...a,
    codes: codeRows.filter((c) => c.application_id === a.id),
  }));

  const tab = searchParams?.tab;
  const orderList = (orders as Order[]) || [];
  const locale = parseLocale(cookies().get("noma_locale")?.value);
  return (
    <AdminDashboardClient
      initialTab={tab === "applications" || tab === "stores" || tab === "products" ? tab : "analytics"}
      adminEmail={access.ctx.email || ""}
      applications={appsWithCodes}
      stores={(stores as unknown as Store[]) || []}
      products={(products as Product[]) || []}
      customers={(customers as Profile[]) || []}
      orders={orderList}
      revenueDays={getWeeklyRevenue(orderList, locale)}
      categories={(categories as Category[]) || []}
      auditLogs={logs || []}
    />
  );
}
