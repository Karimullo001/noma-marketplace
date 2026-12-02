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
    expect(worker).toContain("at least once");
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

  it("releases failed Telegram webhook claims and returns retryable 503 responses", () => {
    const idempotency = read("lib/idempotency/index.ts");
    expect(idempotency).toContain("export async function releaseProcessedUpdate");
    expect(idempotency).toContain('.from("processed_updates")');
    expect(idempotency).toContain('.delete()');
    for (const bot of ["customer", "seller", "admin", "payment"]) {
      const route = read(`app/api/telegram/${bot}/webhook/route.ts`);
      expect(route).toContain("releaseProcessedUpdate");
      expect(route).toContain('status: 503');
      expect(route).not.toContain('retryable ? 503 : 200');
    }
  });

  it("does not claim jobs that have no executable handler and does not fake SLA success", () => {
    const worker = read("app/api/cron/worker/route.ts");
    expect(worker).toContain("No registered job handlers");
    expect(worker).toContain("implemented: false, skipped: true");
    expect(worker).not.toContain('rpc("claim_jobs_batch"');
  });


  it("does not hide worker or outbox database failures", () => {
    const worker = read("app/api/cron/worker/route.ts");
    const outbox = read("lib/telegram/outbox.ts");
    expect(worker).toContain('status: ok ? 200 : 503');
    expect(worker).toContain('cron_worker_lock_acquire_failed');
    expect(worker).toContain('cron_worker_lock_release_failed');
    expect(worker).toContain('reservation_cleanup_failed');
    expect(outbox).toContain('outbox_claim_failed');
    expect(outbox).toContain('outbox_item_dispatch_exception');
    expect(outbox).toContain('outbox_blocked_chat_unlink_failed');
  });

  it("routes seller catalog writes through server-side authorization and queues moderation", () => {
    const createRoute = read("app/api/sotuvchi/products/route.ts");
    const updateRoute = read("app/api/sotuvchi/products/[id]/route.ts");
    const storeRoute = read("app/api/sotuvchi/store/route.ts");
    const stockRoute = read("app/api/sotuvchi/stock/route.ts");

    expect(createRoute).toContain("createAdminSupabaseClient()");
    expect(createRoute).toContain('moderation_status: "pending"');
    expect(createRoute).toContain("is_active: false");
    expect(updateRoute).toContain("createAdminSupabaseClient()");
    expect(updateRoute).toContain('moderation_status: "pending"');
    expect(stockRoute).toContain("variant.reserved");
    expect(storeRoute).toContain("verification_status: \"pending\"");
    expect(storeRoute).toContain("working_hours: hours.value");
    expect(storeRoute).not.toContain("socialLinks.working_hours =");
  });

  it("exposes explicit admin approval and rejection workflows", () => {
    const storeApi = read("app/api/admin/stores/route.ts");
    const productApi = read("app/api/admin/products/route.ts");
    const dashboard = read("components/admin/admin-dashboard-client.tsx");

    expect(storeApi).toContain('verification_status: z.enum(["approved", "rejected", "pending", "suspended"])');
    expect(storeApi).toContain("rejection_reason");
    expect(productApi).toContain('action: z.enum(["deactivate", "activate", "approve", "reject", "delete"])');
    expect(productApi).toContain('moderation_status: "approved"');
    expect(productApi).toContain('moderation_status: "rejected"');
    expect(dashboard).toContain('verification_status: "approved"');
    expect(dashboard).toContain('action: "approve"');
    expect(dashboard).toContain('action: "reject"');
  });

  it("requires administrator-verified store coordinates before approval", () => {
    const storeApi = read("app/api/admin/stores/route.ts");
    const dashboard = read("components/admin/admin-dashboard-client.tsx");
    expect(storeApi).toContain("verify_location: z.boolean().optional()");
    expect(storeApi).toContain("location_verified_at");
    expect(storeApi).toContain("verification_status === \"approved\" && !hasVerifiedLocation");
    expect(dashboard).toContain("Xarita manzilini tasdiqlash");
    expect(dashboard).toContain("verify_location: true");
    expect(dashboard).toContain("Avval xarita manzilini tasdiqlang");
  });

  it("allows phone changes only after SMS OTP and stores them encrypted", () => {
    const profileApi = read("app/api/xaridor/profile/route.ts");
    const smsVerifyApi = read("app/api/auth/sms/verify/route.ts");
    expect(profileApi).toContain("Telefon raqamini o'zgartirish uchun avval SMS OTP orqali tasdiqlang");
    expect(profileApi).not.toContain("encryptSensitive(phone)");
    expect(profileApi).not.toContain("computeBlindIndex(phone)");
    expect(smsVerifyApi).toContain("encryptSensitive(parsed.data.phone)");
    expect(smsVerifyApi).toContain("computeBlindIndex(parsed.data.phone)");
    expect(smsVerifyApi).toContain("phone_encrypted");
    expect(smsVerifyApi).toContain("phone_key_version");
    expect(smsVerifyApi).toContain("phone_hash");
  });

  it("uses atomic AI quota accounting and never recommends unapproved or unavailable products", () => {
    const aiRoute = read("app/api/xaridor/ai-look/route.ts");
    const usageRoute = read("app/api/xaridor/ai-look/usage/route.ts");
    const client = read("components/xaridor/ai-stylist-client.tsx");

    expect(aiRoute).toContain('rpc("consume_look"');
    expect(aiRoute).toContain('rpc("refund_look"');
    expect(aiRoute).toContain('moderation_status", "approved"');
    expect(aiRoute).toContain('hidden_due_to_reports", false');
    expect(aiRoute).toContain('store.verification_status", "approved"');
    expect(aiRoute).toContain("stock_quantity");
    expect(aiRoute).toContain("maxAttempts: 5");
    expect(aiRoute).toContain("windowMinutes: 1");
    expect(aiRoute).toContain("new Set(ids).size === ids.length");
    expect(aiRoute).toContain('product.gender === "unisex"');
    expect(aiRoute).not.toContain('.from("audit_logs")');
    expect(aiRoute).not.toContain("5614 6803 0152 3011");
    expect(aiRoute).not.toContain("PAYMENT_CARD");
    expect(aiRoute).not.toContain("filteredProducts.slice(0, 3)");
    expect(usageRoute).toContain('.from("ai_look_balances")');
    expect(usageRoute).not.toContain('.from("audit_logs")');
    expect(client).not.toContain("5614 6803 0152 3011");
    expect(client).not.toContain("To&apos;lov qildim (Tasdiqlash)");
    expect(client).toContain("to'lovni amalga oshirmang");
  });

  it("requires SMS-verified phone for free AI trials and blocks direct phone edits", () => {
    const aiRoute = read("app/api/xaridor/ai-look/route.ts");
    const profileApi = read("app/api/xaridor/profile/route.ts");
    expect(aiRoute).toContain("V2_CONFIG.trialRequiresPhone");
    expect(aiRoute).toContain("!profile.phone_hash");
    expect(profileApi).toContain("Telefon raqamini o'zgartirish uchun avval SMS OTP orqali tasdiqlang");
    expect(profileApi).not.toContain("encryptSensitive(phone)");
    expect(profileApi).not.toContain("computeBlindIndex(phone)");
  });

  it("keeps PostgreSQL dollar-quoted migration blocks balanced", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    const standardDelimiters = sql.match(/\$\$/g) || [];
    const checkoutDelimiters = sql.match(/\$checkout\$/g) || [];
    expect(standardDelimiters.length % 2).toBe(0);
    expect(checkoutDelimiters.length).toBe(4);
    expect(sql).not.toContain("\nDO $\n");
    expect(sql).not.toContain("\nEND $;");
    expect(sql).not.toContain("\nAS $\n");
  });

  it("does not expose internal SQL errors from checkout to customers", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    expect(sql).toContain("IF SQLSTATE = 'P0001' THEN");
    expect(sql).toContain("RAISE WARNING 'Checkout transaction failed with SQLSTATE %'");
    expect(sql).toContain("Buyurtmani rasmiylashtirishda ichki xatolik yuz berdi");
  });

  it("resets paid AI quota per subscription period and refunds safely", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    const aiRoute = read("app/api/xaridor/ai-look/route.ts");
    const usageRoute = read("app/api/xaridor/ai-look/usage/route.ts");

    expect(sql).toContain("ADD COLUMN IF NOT EXISTS billing_period_end");
    expect(sql).toContain("DROP FUNCTION IF EXISTS public.consume_look(TEXT,TEXT,INT,INT,TEXT)");
    expect(sql).toContain("v_bal.monthly_period_end IS DISTINCT FROM p_period_end");
    expect(sql).toContain("AND monthly_period_end IS NOT DISTINCT FROM v_usage.billing_period_end");
    expect(sql).toContain("WHEN daily_date = v_today THEN GREATEST(0, daily_used - 1)");
    expect(sql).toContain("REVOKE EXECUTE ON FUNCTION public.consume_look(TEXT,TEXT,INT,INT,TEXT,TIMESTAMPTZ)");
    expect(aiRoute).toContain("p_period_end: plan === \"free\" ? null : subscription?.period_end ?? null");
    expect(aiRoute).toContain("monthly_period_end");
    expect(usageRoute).toContain("monthly_period_end");
    expect(usageRoute).toContain("subscription?.period_end === balance?.monthly_period_end");
    expect(sql.split("\nCOMMIT;").length - 1).toBe(1);
    expect((sql.match(/\$ai_consume\$/g) || []).length).toBe(2);
    expect((sql.match(/\$ai_refund\$/g) || []).length).toBe(2);
  });

  it("uses transactional checkout idempotency and validates catalog, stock and delivery", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    const route = read("app/api/xaridor/checkout/route.ts");
    const client = read("components/xaridor/checkout-client.tsx");

    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.checkout_idempotency");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.checkout_cart_idempotent");
    expect(sql).toContain("ON CONFLICT(customer_id,idempotency_key) DO NOTHING");
    expect(sql).toContain("idempotency_key_reused");
    expect(sql).toContain("moderation_status <> 'approved'");
    expect(sql).toContain("verification_status <> 'approved'");
    expect(sql).toContain("stock_quantity-COALESCE(reserved,0)");
    expect(sql).toContain("delivery_fee_zones");
    expect(sql).toContain("location_verified_at");
    expect(sql).toContain("stores_location_coordinates_check");
    expect(sql).toContain("lat BETWEEN -90 AND 90");
    expect(sql).toContain("lng BETWEEN -180 AND 180");
    expect(sql).toContain("'card_on_delivery'::text");
    expect(sql).toContain("payment_records_provider_check");
    expect(sql).toContain("orders_payment_status_check");
    expect(sql).toContain("'awaiting_confirmation'::text");
    expect(sql).toContain("'pay_on_delivery'::text");
    expect(sql).toContain("'pay_at_store'::text");
    expect(sql).toContain("'paid_to_seller'::text");
    expect(sql).toContain("'disputed'::text");
    expect(route).toContain('rpc("checkout_cart_idempotent"');
    expect(route).toContain('result?.code === "idempotency_key_reused" ? 409 : 400');
    expect(route).not.toContain('.from("app_settings")');
    expect(client).toContain('X-Idempotency-Key');
    expect(client).toContain("idempotencyRef.current");
    expect(client).toContain("if (!coords)");
    expect(client).toContain("handleManualCoordinates");
    expect(client).toContain("Google Maps kenglik (latitude)");
    expect(client).toContain("Google Maps uzunlik (longitude)");
  });

  it("wires seller cash-on-delivery payment confirmation to an ownership-checked ledger transition", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    const paymentApi = read("app/api/sotuvchi/orders/[id]/payment/route.ts");
    const sellerUi = read("components/sotuvchi/seller-orders-client.tsx");
    const customerUi = read("components/xaridor/orders-client.tsx");

    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.transition_payment");
    expect(sql).toContain("v_actor.role = 'seller' AND v_seller_id = p_actor_id");
    expect(sql).toContain("FROM public.orders");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("UPDATE public.payment_records");
    expect(sql).toContain("v_order.status = 'delivered'");
    expect(sql).toContain("v_order.payment_method IN ('cash_on_delivery', 'card_on_delivery')");
    expect(sql).toContain("FROM public.profiles");
    expect(sql).toContain("INTO v_customer_chat_id");
    expect(sql).toContain("INSERT INTO public.notifications_outbox");
    expect(sql).toContain("E'✅ <b>To''lov qabul qilindi</b>");
    expect(sql).toContain("'order_payment_received:' || p_order_id::text");
    expect(sql).toContain("ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING");
    expect(sql).toContain("REVOKE EXECUTE ON FUNCTION public.transition_payment(UUID,UUID,TEXT)");
    expect(sql).toContain("v_total,p_payment_method,'pay_on_delivery'");
    expect(paymentApi).toContain('requireRole(["seller"])');
    expect(paymentApi).toContain('rpc("transition_payment"');
    expect(paymentApi).toContain('order.status !== "delivered"');
    expect(paymentApi).toContain('["cash_on_delivery", "card_on_delivery"]');
    expect(paymentApi).toContain("store.seller_id !== guard.ctx.userId");
    expect(paymentApi).toContain("if (!result.idempotent_replay)");
    expect(sellerUi).toContain("To'lovni qabul qildim");
    expect(sellerUi).toContain('order.status === "delivered"');
    expect(sellerUi).toContain('["cash_on_delivery", "card_on_delivery"]');
    expect(sellerUi).toContain("/payment");
    expect(customerUi).toContain('"paid_to_seller", "paid"');
    expect(customerUi).toContain("Sotuvchiga to'langan");
  });

  it("blocks unpaid online delivery and unilateral seller delivery-fee changes", () => {
    const sql = read("supabase/migrations/20261201225000_production_hardening.sql");
    const sellerUi = read("components/sotuvchi/seller-orders-client.tsx");

    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.transition_order_status");
    expect(sql).toContain("v_order.payment_status NOT IN ('paid_to_seller', 'pay_on_delivery', 'pay_at_store')");
    expect(sql).toContain("buyer_consent_required");
    expect(sql).toContain("buyer_consent_required");
    expect(sql).toContain("REVOKE EXECUTE ON FUNCTION public.transition_order_status(UUID,UUID,TEXT,NUMERIC,TEXT,TEXT,TEXT,TEXT)");
    expect(sellerUi).toContain("Yetkazish narxi (checkoutda tasdiqlangan)");
    expect(sellerUi).toContain("readOnly");
    expect(sellerUi).toContain("cursor-not-allowed");
  });

  it("separates marketplace GMV from confirmed seller payments in admin analytics", () => {
    const dashboard = read("components/admin/admin-dashboard-client.tsx");
    const miniApi = read("app/api/admin/mini-app/route.ts");
    const telegramAdmin = read("app/api/telegram/admin/webhook/route.ts");
    const miniPage = read("app/admin/tg/page.tsx");

    for (const source of [dashboard, miniApi, telegramAdmin]) {
      expect(source).toContain('"paid_to_seller", "paid"');
      expect(source).toContain("outstandingPayment");
    }
    expect(dashboard).toContain("Sotuvchiga to'langan");
    expect(dashboard).toContain("To'lov kutilmoqda");
    expect(miniPage).toContain("paidToSellerTotal");
    expect(miniPage).toContain("Sotuvchiga tushgan to'lov");
  });

  it("expires checkout idempotency records and fails closed on cleanup errors", () => {
    const cleanup = read("app/api/cron/cleanup/route.ts");
    expect(cleanup).toContain('.from("checkout_idempotency").delete()');
    expect(cleanup).toContain("30 * 24 * 3600_000");
    expect(cleanup).toContain('status: 503');
    expect(cleanup).toContain("Cleanup deletion failed");
    expect(cleanup).toContain("checkout_idempotency: 30");
  });

  it("fails backup when secrets or encrypted artifacts are missing", () => {
    const workflow = read(".github/workflows/backup.yml");
    expect(workflow).toContain("exit 1");
    expect(workflow).toContain("gpg --batch");
    expect(workflow).toContain("if-no-files-found: error");
    expect(workflow).not.toContain("exit 0");
  });
});
