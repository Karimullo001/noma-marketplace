import { NextRequest, NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/telegram/config";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { processOutboxBatch } from "@/lib/telegram/outbox";
import { logEvent } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const WORKER_BUDGET_MS = 8000;

async function withAdvisoryLock(
  lockName: string,
  fn: () => Promise<Record<string, unknown>>
): Promise<{ skipped?: boolean; result?: Record<string, unknown> }> {
  const admin = createAdminSupabaseClient();
  if (!admin) return { skipped: true };

  const { data: acquired } = await admin.rpc("try_cron_lock", { p_lock_name: lockName });
  if (!acquired) {
    return { skipped: true };
  }

  try {
    const result = await fn();
    return { result };
  } finally {
    await admin.rpc("release_cron_lock", { p_lock_name: lockName });
  }
}

export async function POST(req: NextRequest) {
  if (!verifyCronSecret(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  const hasBudget = () => Date.now() - startedAt < WORKER_BUDGET_MS - 1500;
  const summary: Record<string, unknown> = {};

  // 1. Outbox dispatch
  if (hasBudget()) {
    summary.outbox = await withAdvisoryLock("cron_worker_outbox", async () => {
      return await processOutboxBatch(20);
    });
  }

  // 2. Jobs queue
  // Do not claim jobs until a handler registry exists. Claiming without execution
  // strands work in "processing" and falsely reports successful processing.
  summary.jobs = { skipped: true, reason: "No registered job handlers; queue left untouched." };

  // 3. Reservations expiry
  if (hasBudget()) {
    summary.reservations = await withAdvisoryLock("cron_worker_reservations", async () => {
      const admin = createAdminSupabaseClient();
      if (!admin) return { released: 0 };
      const { data: released } = await admin.rpc("release_expired_reservations");
      return { released: typeof released === "number" ? released : 0 };
    });
  }

  // 4. Payments SLA is intentionally reported as unimplemented until real
  // deadline queries and notification handlers are registered.
  summary.paymentsSla = { implemented: false, skipped: true };

  // Record last worker run timestamp
  const admin = createAdminSupabaseClient();
  if (admin) {
    await admin.from("app_settings").upsert({
      key: "cron_last_worker",
      value: { ran_at: new Date().toISOString(), duration_ms: Date.now() - startedAt },
      updated_at: new Date().toISOString(),
    });
  }

  logEvent("info", "cron_worker_done", { latency_ms: Date.now() - startedAt });
  return NextResponse.json({ ok: true, duration_ms: Date.now() - startedAt, summary });
}
