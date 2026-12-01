import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const read = (relativePath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");

describe("Phase 1 production remediation", () => {
  it("revokes browser execution from privileged SECURITY DEFINER routines", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    expect(sql).toContain("REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("REVOKE %s (%I) ON TABLE public.%I FROM %I");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION %s TO service_role");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role");
    expect(sql).toContain("SET search_path = pg_catalog, public");
  });

  it("requires approved products and verified stores for public catalog visibility", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    expect(sql).toContain("moderation_status = 'approved'");
    expect(sql).toContain("hidden_due_to_reports = FALSE");
    expect(sql).toContain("verification_status = 'approved'");
  });

  it("fixes outbox payment bot type and uses the allowed processing state", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    const worker = read("lib/telegram/outbox.ts");
    expect(sql).toContain("'customer', 'seller', 'admin', 'payment'");
    expect(sql).toContain("SET status = 'processing'");
    expect(sql).toContain("attempts = o.attempts + 1");
    expect(sql).toContain("Maximum attempts reached after an expired worker lease");
    expect(worker).toContain('item.status !== "processing"');
    expect(worker).toContain("Math.max(1, item.attempts || 1)");
    expect(worker).toContain("at-least-once");
    expect(worker).not.toContain('dispatchOutboxItem(outboxId).catch');
  });

  it("synchronizes legacy and newer order status fields", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    expect(sql).toContain("sync_order_status_columns");
    expect(sql).toContain("BEFORE INSERT OR UPDATE OF status, order_status");
    expect(sql).toContain("WHEN 'out_for_delivery' THEN 'shipped'");
  });

  it("has atomic rate limiting and fail-closed Telegram update claims", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    const rateLimiter = read("lib/security/rate-limit.ts");
    const idempotency = read("lib/idempotency/index.ts");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.consume_rate_limit");
    expect(rateLimiter).toContain('rpc("consume_rate_limit"');
    expect(idempotency).toContain("TelegramIdempotencyUnavailableError");
    expect(idempotency).not.toContain("if (!admin) return true");
  });

  it("does not claim jobs that have no executable handler and does not fake SLA success", () => {
    const worker = read("app/api/cron/worker/route.ts");
    expect(worker).toContain("No registered job handlers");
    expect(worker).toContain("implemented: false, skipped: true");
    expect(worker).not.toContain('rpc("claim_jobs_batch"');
  });

  it("fails backup when secrets or encrypted artifacts are missing", () => {
    const workflow = read(".github/workflows/backup.yml");
    expect(workflow).toContain("exit 1");
    expect(workflow).toContain("gpg --batch");
    expect(workflow).toContain("if-no-files-found: error");
    expect(workflow).not.toContain("exit 0");
  });
});
