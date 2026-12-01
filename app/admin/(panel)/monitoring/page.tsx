import React from "react";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function AdminMonitoringPage() {
  const admin = createAdminSupabaseClient();

  let outboxPending = 0;
  let outboxDead = 0;
  let jobsPending = 0;
  let jobsFailed = 0;
  let orders24h = 0;

  if (admin) {
    const yesterday = new Date(Date.now() - 24 * 3600_000).toISOString();
    const [op, od, jp, jf, ord] = await Promise.all([
      admin.from("notifications_outbox").select("id", { count: "exact", head: true }).eq("status", "pending"),
      admin.from("notifications_outbox").select("id", { count: "exact", head: true }).eq("status", "dead"),
      admin.from("jobs").select("id", { count: "exact", head: true }).eq("status", "pending"),
      admin.from("jobs").select("id", { count: "exact", head: true }).in("status", ["failed", "dead"]),
      admin.from("orders").select("id", { count: "exact", head: true }).gte("created_at", yesterday),
    ]);
    outboxPending = op.count ?? 0;
    outboxDead = od.count ?? 0;
    jobsPending = jp.count ?? 0;
    jobsFailed = jf.count ?? 0;
    orders24h = ord.count ?? 0;
  }

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-black text-primary">Tizim Monitoringi</h1>
        <p className="text-xs text-muted-foreground">
          Outbox navbati, jobs, cron holati va 24 soatlik ko&apos;rsatkichlar
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-border">
          <p className="text-xs text-muted-foreground">Outbox (kutilmoqda)</p>
          <p className="text-2xl font-black text-primary">{outboxPending}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-border">
          <p className="text-xs text-muted-foreground">Outbox (dead)</p>
          <p className="text-2xl font-black text-rose-600">{outboxDead}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-border">
          <p className="text-xs text-muted-foreground">Jobs (kutilmoqda / xato)</p>
          <p className="text-2xl font-black text-primary">
            {jobsPending} / <span className="text-rose-600">{jobsFailed}</span>
          </p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-border">
          <p className="text-xs text-muted-foreground">Buyurtmalar (24 soat)</p>
          <p className="text-2xl font-black text-emerald-600">{orders24h}</p>
        </div>
      </div>
    </div>
  );
}
