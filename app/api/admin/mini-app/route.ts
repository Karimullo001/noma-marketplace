import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/guards";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireRole(["admin"]);
  if (!guard.ok) return guard.response;

  const admin = createAdminSupabaseClient();
  if (!admin) return NextResponse.json({ error: "Supabase ulanmagan" }, { status: 503 });

  const [
    usersRes,
    storesRes,
    productsCountRes,
    ordersRes,
    appsRes,
    complaintsRes,
    analyticsRes,
    activeStoresRes,
    suspendedStoresRes,
    pendingApplicationsRes,
  ] = await Promise.all([
    admin.from("profiles").select("id", { count: "exact", head: true }),
    admin.from("stores").select("id, name, city, phone, category, status, created_at").order("created_at", { ascending: false }),
    admin.from("products").select("id", { count: "exact", head: true }).eq("is_archived", false),
    admin.from("orders").select("id, order_number, total_amount, status, created_at, customer_name").order("created_at", { ascending: false }).limit(10),
    admin.from("seller_applications").select("*").order("created_at", { ascending: false }).limit(20),
    admin.from("admin_complaint_queue").select("id,details,created_at").order("resolved").order("created_at", { ascending: false }).limit(100),
    admin.rpc("marketplace_order_analytics", { p_store_id: null }),
    admin.from("stores").select("id", { count: "exact", head: true }).eq("status", "active"),
    admin.from("stores").select("id", { count: "exact", head: true }).eq("status", "suspended"),
    admin.from("seller_applications").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);

  if (
    !analyticsRes.data || [
      usersRes, storesRes, productsCountRes, ordersRes, appsRes, complaintsRes, analyticsRes,
      activeStoresRes, suspendedStoresRes, pendingApplicationsRes,
    ].some((result) => result.error)
  ) {
    return NextResponse.json({ error: "Admin ma'lumotlarini yuklab bo'lmadi" }, { status: 503 });
  }
  const { totalOrders, pendingOrders, totalRevenue, dailySeries } = analyticsRes.data;

  const complaints = (complaintsRes.data || []).map((l) => {
    const details = (l.details || {}) as Record<string, unknown>;
    return {
      id: l.id,
      reporter_role: (details.actor_role as string) || "customer",
      reporter_name: (details.reporter_name as string) || "Foydalanuvchi",
      reporter_phone: (details.reporter_phone as string) || "",
      subject: (details.subject as string) || "Murojaat",
      description: (details.description as string) || "",
      status: (details.status as string) || "pending",
      created_at: l.created_at,
    };
  });

  return NextResponse.json({
    stats: {
      usersCount: usersRes.count ?? 0,
      activeStores: activeStoresRes.count ?? 0,
      suspendedStores: suspendedStoresRes.count ?? 0,
      productsCount: productsCountRes.count || 0,
      ordersCount: totalOrders,
      pendingOrders,
      gmv: totalRevenue,
      pendingComplaints: complaints.filter((c) => c.status === "pending").length,
      pendingApplications: pendingApplicationsRes.count ?? 0,
    },
    dailySeries,
    recentOrders: ordersRes.data ?? [],
    stores: storesRes.data ?? [],
    applications: appsRes.data || [],
    complaints,
  });
}
