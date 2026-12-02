import { NextRequest, NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/telegram/config";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { processOutboxBatch } from "@/lib/telegram/outbox";
import { logEvent } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const WORKER_BUDGET_MS = 8000;

type LockResult = {
  skipped?: boolean;
  reason?: string;
  result?: Record<string, unknown>;
  error?: string;
};

async function withAdvisoryLock(
  lockName: string,
  fn: () => Promise<Record<string, unknown>>
): Promise<LockResult> {
  const admin = createAdminSupabaseClient();
  if (!admin) {
    logEvent("error", "cron_worker_admin_client_unavailable", { lock_name: lockName });
    return { skipped: true, error: "Server database client is unavailable." };
  }

  const { data: acquired, error: acquireError } = await admin.rpc("try_cron_lock", {
    p_lock_name: lockName,
  });

  if (acquireError) {
    logEvent("error", "cron_worker_lock_acquire_failed", {
      lock_name: lockName,
      message: acquireError.message,
    });
    return { skipped: true, error: "Could not acquire worker lock." };
  }
  if (!acquired) return { skipped: true, reason: "Another worker currently owns this lock." };

  let result: Record<string, unknown> | undefined;
  let operationError: string | undefined;

  try {
    result = await fn();
  } catch (err) {
    operationError = err instanceof Error ? err.message : "Unknown worker operation error";
    logEvent("error", "cron_worker_operation_failed", {
      lock_name: lockName,
      message: operationError,
    });
  }

  const { error: releaseError } = await admin.rpc("release_cron_lock", {
    p_lock_name: lockName,
  });

  if (releaseError) {
    logEvent("error", "cron_worker_lock_release_failed", {
      lock_name: lockName,
      message: releaseError.message,
    });
  }

  if (operationError) return { error: "Worker operation failed." };
  if (releaseError) return { result, error: "Worker lock release failed." };
  return { result };
}

export async function POST(req: NextRequest) {
  if (!verifyCronSecret(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminSupabaseClient();
  if (!admin) {
    logEvent("error", "cron_worker_admin_client_unavailable");
    return NextResponse.json({ error: "Server database client is unavailable." }, { status: 503 });
  }

  const startedAt = Date.now();
  const hasBudget = () => Date.now() - startedAt < WORKER_BUDGET_MS - 1500;
  const summary: Record<string, unknown> = {};
  const errors: string[] = [];

  // 1. Durable Telegram outbox
  if (hasBudget()) {
    const outbox = await withAdvisoryLock("cron_worker_outbox", async () => {
      const result = await processOutboxBatch(20);
      return result as unknown as Record<string, unknown>;
    });
    summary.outbox = outbox;
    if (outbox.error) errors.push("outbox_worker_failed");
    if (typeof outbox.result?.error === "string") errors.push("outbox_claim_failed");
  } else {
    summary.outbox = { skipped: true, reason: "Worker execution budget exhausted." };
  }

  // 2. Jobs queue
  // Do not claim jobs until a handler registry exists. Claiming without execution
  // strands work in "processing" and falsely reports successful processing.
  summary.jobs = { implemented: false, skipped: true, reason: "No registered job handlers; queue left untouched." };

  // 3. Reservations expiry
  if (hasBudget()) {
    const reservations = await withAdvisoryLock("cron_worker_reservations", async () => {
      const { data: released, error } = await admin.rpc("release_expired_reservations");
      if (error) {
        throw new Error(error.message);
      }
      return { released: typeof released === "number" ? released : 0 };
    });
    summary.reservations = reservations;
    if (reservations.error) errors.push("reservation_cleanup_failed");
  } else {
    summary.reservations = { skipped: true, reason: "Worker execution budget exhausted." };
  }

  // 4. Payments SLA is intentionally not reported as a successful check.
  summary.paymentsSla = { implemented: false, skipped: true };

  const durationMs = Date.now() - startedAt;
  const { error: heartbeatError } = await admin.from("app_settings").upsert({
    key: "cron_last_worker",
    value: {
      ran_at: new Date().toISOString(),
      duration_ms: durationMs,
      ok: errors.length === 0,
      errors,
    },
    updated_at: new Date().toISOString(),
  });

  if (heartbeatError) {
    errors.push("worker_heartbeat_write_failed");
    logEvent("error", "cron_worker_heartbeat_write_failed", { message: heartbeatError.message });
  }

  const ok = errors.length === 0;
  logEvent(ok ? "info" : "error", "cron_worker_done", {
    latency_ms: Date.now() - startedAt,
    ok,
    errors,
  });

  return NextResponse.json(
    {
      ok,
      partial: true,
      duration_ms: Date.now() - startedAt,
      summary,
      errors,
    },
    { status: ok ? 200 : 503 }
  );
}
