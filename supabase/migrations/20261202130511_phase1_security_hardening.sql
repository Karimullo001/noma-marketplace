-- NOMA Phase 1: security permissions, webhook idempotency, and outbox recovery.

-- Revoke client execution from all public SECURITY DEFINER functions.
-- Only the three read-only identity helpers are retained for authenticated RLS policies.
DO $$
DECLARE
  fn RECORD;
  fn_signature TEXT;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = TRUE
  LOOP
    fn_signature := fn.signature::text;

    EXECUTE format(
      'ALTER FUNCTION %s SET search_path = pg_catalog, extensions, public, pg_temp',
      fn_signature
    );

    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated',
      fn_signature
    );

    IF fn.proname IN ('is_admin', 'is_seller', 'current_store_id') THEN
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION %s TO anon, authenticated, service_role',
        fn_signature
      );
    ELSE
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION %s TO service_role',
        fn_signature
      );
    END IF;
  END LOOP;
END
$$;

-- The payment bot is a real configured bot type; approval notifications must be insertable.
ALTER TABLE public.notifications_outbox
  DROP CONSTRAINT IF EXISTS notifications_outbox_bot_type_check;

ALTER TABLE public.notifications_outbox
  ADD CONSTRAINT notifications_outbox_bot_type_check
  CHECK (bot_type = ANY (ARRAY['customer', 'seller', 'admin', 'payment']));

-- Canonical outbox in-flight status is processing, matching the live CHECK constraint.
-- Expired leases are eligible to be reclaimed after a worker crash.
CREATE OR REPLACE FUNCTION public.claim_outbox_batch(
  p_limit INT DEFAULT 20,
  p_lease_seconds INT DEFAULT 60
)
RETURNS SETOF public.notifications_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 100';
  END IF;

  IF p_lease_seconds IS NULL OR p_lease_seconds < 10 OR p_lease_seconds > 900 THEN
    RAISE EXCEPTION 'p_lease_seconds must be between 10 and 900';
  END IF;

  RETURN QUERY
  WITH picked AS (
    SELECT o.id
    FROM public.notifications_outbox AS o
    WHERE o.attempts < o.max_attempts
      AND (
        (
          o.status IN ('pending', 'failed')
          AND o.next_attempt_at <= NOW()
          AND o.deliver_after <= NOW()
          AND (o.locked_until IS NULL OR o.locked_until < NOW())
        )
        OR
        (
          o.status = 'processing'
          AND o.locked_until IS NOT NULL
          AND o.locked_until < NOW()
        )
      )
    ORDER BY o.next_attempt_at ASC, o.created_at ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.notifications_outbox AS o
  SET status = 'processing',
      attempts = o.attempts + 1,
      locked_until = NOW() + make_interval(secs => p_lease_seconds),
      updated_at = NOW()
  FROM picked
  WHERE o.id = picked.id
  RETURNING o.*;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.claim_outbox_batch(INT, INT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_outbox_batch(INT, INT) TO service_role;

-- Durable Telegram webhook processing state. Existing records are historical and
-- treated as completed; new deliveries are leased and can be retried after failure.
ALTER TABLE public.processed_updates
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'completed',
  ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error TEXT;

ALTER TABLE public.processed_updates
  DROP CONSTRAINT IF EXISTS processed_updates_status_check;

ALTER TABLE public.processed_updates
  ADD CONSTRAINT processed_updates_status_check
  CHECK (status IN ('processing', 'completed', 'failed'));

CREATE INDEX IF NOT EXISTS idx_processed_updates_retry
  ON public.processed_updates (status, locked_until)
  WHERE status <> 'completed';

CREATE OR REPLACE FUNCTION public.claim_processed_update(
  p_bot_type TEXT,
  p_update_id BIGINT,
  p_lease_seconds INT DEFAULT 90
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_claimed_id BIGINT;
BEGIN
  IF p_bot_type NOT IN ('customer', 'seller', 'admin', 'payment')
     OR p_update_id IS NULL
     OR p_lease_seconds < 10
     OR p_lease_seconds > 900 THEN
    RAISE EXCEPTION 'Invalid Telegram update claim parameters';
  END IF;

  INSERT INTO public.processed_updates (
    bot_type, update_id, status, attempts, locked_until, last_error, completed_at
  )
  VALUES (
    p_bot_type, p_update_id, 'processing', 1,
    NOW() + make_interval(secs => p_lease_seconds), NULL, NULL
  )
  ON CONFLICT (bot_type, update_id) DO UPDATE
  SET status = 'processing',
      attempts = public.processed_updates.attempts + 1,
      locked_until = NOW() + make_interval(secs => p_lease_seconds),
      last_error = NULL,
      completed_at = NULL
  WHERE public.processed_updates.status = 'failed'
     OR (
       public.processed_updates.status = 'processing'
       AND (
         public.processed_updates.locked_until IS NULL
         OR public.processed_updates.locked_until < NOW()
       )
     )
  RETURNING id INTO v_claimed_id;

  RETURN v_claimed_id IS NOT NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_processed_update(
  p_bot_type TEXT,
  p_update_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  UPDATE public.processed_updates
  SET status = 'completed',
      completed_at = NOW(),
      locked_until = NULL,
      last_error = NULL
  WHERE bot_type = p_bot_type
    AND update_id = p_update_id
    AND status = 'processing';

  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fail_processed_update(
  p_bot_type TEXT,
  p_update_id BIGINT,
  p_error TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  UPDATE public.processed_updates
  SET status = 'failed',
      locked_until = NULL,
      last_error = LEFT(COALESCE(p_error, 'Webhook handler failed'), 1000)
  WHERE bot_type = p_bot_type
    AND update_id = p_update_id
    AND status = 'processing';

  RETURN FOUND;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.claim_processed_update(TEXT, BIGINT, INT)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_processed_update(TEXT, BIGINT)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fail_processed_update(TEXT, BIGINT, TEXT)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_processed_update(TEXT, BIGINT, INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_processed_update(TEXT, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_processed_update(TEXT, BIGINT, TEXT) TO service_role;


-- 6) RLS public visibility must require both store verification and product moderation.
DROP POLICY IF EXISTS "Public read active stores" ON public.stores;
CREATE POLICY "Public read active stores"
  ON public.stores
  FOR SELECT
  TO anon, authenticated
  USING (
    (status = 'active' AND verification_status = 'approved')
    OR seller_id = auth.uid()
    OR is_admin()
  );

DROP POLICY IF EXISTS "Public reads live products from active stores" ON public.products;
CREATE POLICY "Public reads live products from active stores"
  ON public.products
  FOR SELECT
  TO anon, authenticated
  USING (
    (
      is_active = TRUE
      AND is_archived = FALSE
      AND moderation_status = 'approved'
      AND hidden_due_to_reports = FALSE
      AND EXISTS (
        SELECT 1
        FROM public.stores AS s
        WHERE s.id = products.store_id
          AND s.status = 'active'
          AND s.verification_status = 'approved'
      )
    )
    OR store_id = current_store_id()
    OR is_admin()
  );

DROP POLICY IF EXISTS "Public reads variants of visible products" ON public.product_variants;
CREATE POLICY "Public reads variants of visible products"
  ON public.product_variants
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.products AS p
      JOIN public.stores AS s ON s.id = p.store_id
      WHERE p.id = product_variants.product_id
        AND p.is_active = TRUE
        AND p.is_archived = FALSE
        AND p.moderation_status = 'approved'
        AND p.hidden_due_to_reports = FALSE
        AND s.status = 'active'
        AND s.verification_status = 'approved'
    )
    OR EXISTS (
      SELECT 1
      FROM public.products AS own_product
      WHERE own_product.id = product_variants.product_id
        AND own_product.store_id = current_store_id()
    )
    OR is_admin()
  );

-- Correct the seller UPDATE policy: seller may edit their store profile but cannot
-- change owner; system-managed status/verification fields are additionally guarded below.
DROP POLICY IF EXISTS "Seller update own store" ON public.stores;
CREATE POLICY "Seller update own store"
  ON public.stores
  FOR UPDATE
  TO authenticated
  USING (seller_id = auth.uid() OR is_admin())
  WITH CHECK (seller_id = auth.uid() OR is_admin());

-- 7) Keep platform-managed fields out of client-side UPDATEs even where a broad
--    owner policy exists. The trusted server role can update them after authorization.
CREATE OR REPLACE FUNCTION public.protect_managed_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_column TEXT;
  v_old JSONB := to_jsonb(OLD);
  v_new JSONB := to_jsonb(NEW);
BEGIN
  IF current_user IN ('postgres', 'supabase_admin', 'service_role')
     OR COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  FOREACH v_column IN ARRAY TG_ARGV LOOP
    IF v_old -> v_column IS DISTINCT FROM v_new -> v_column THEN
      RAISE EXCEPTION 'Column % is managed by NOMA and cannot be changed directly', v_column
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.protect_managed_columns()
  SET search_path = pg_catalog, public, pg_temp;
REVOKE EXECUTE ON FUNCTION public.protect_managed_columns() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_managed_columns() TO anon, authenticated, service_role;

DROP TRIGGER IF EXISTS profiles_protect_managed_columns ON public.profiles;
CREATE TRIGGER profiles_protect_managed_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_managed_columns(
    'role',
    'is_suspended',
    'no_show_count',
    'telegram_id',
    'telegram_chat_id',
    'telegram_username',
    'phone_encrypted',
    'phone_key_version',
    'phone_hash',
    'location_consent_at',
    'created_at'
  );

DROP TRIGGER IF EXISTS stores_protect_managed_columns ON public.stores;
CREATE TRIGGER stores_protect_managed_columns
  BEFORE UPDATE ON public.stores
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_managed_columns(
    'seller_id',
    'status',
    'verification_status',
    'rejection_reason',
    'rating',
    'review_count',
    'location_verified_at',
    'card_encrypted',
    'card_key_version',
    'card_hash',
    'is_founding_store',
    'avg_rating',
    'fulfillment_rate',
    'completed_orders_count',
    'created_at'
  );

DROP TRIGGER IF EXISTS products_protect_managed_columns ON public.products;
CREATE TRIGGER products_protect_managed_columns
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_managed_columns(
    'rating',
    'review_count',
    'sales_count',
    'moderation_status',
    'moderation_reason',
    'report_count',
    'hidden_due_to_reports',
    'created_at'
  );

DROP TRIGGER IF EXISTS product_variants_protect_managed_columns ON public.product_variants;
CREATE TRIGGER product_variants_protect_managed_columns
  BEFORE UPDATE ON public.product_variants
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_managed_columns(
    'reserved',
    'created_at'
  );

-- 8) Bind each allowlisted Telegram admin identity to the existing admin profile.
-- Multiple owner-controlled Telegram IDs may map to the same profile; each ID keeps its own TOTP secret.
ALTER TABLE public.admin_users
  ADD COLUMN IF NOT EXISTS profile_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT;

DROP INDEX IF EXISTS public.idx_admin_users_profile_id_unique;
CREATE INDEX IF NOT EXISTS idx_admin_users_profile_id_idx
  ON public.admin_users(profile_id)
  WHERE profile_id IS NOT NULL;

-- 8) Checkout cannot create an order item from unapproved/unverified catalog data,
--    even when called through a SECURITY DEFINER checkout RPC.
CREATE OR REPLACE FUNCTION public.enforce_order_item_catalog_visibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_visible BOOLEAN;
BEGIN
  SELECT (
    p.is_active = TRUE
    AND p.is_archived = FALSE
    AND p.moderation_status = 'approved'
    AND p.hidden_due_to_reports = FALSE
    AND s.status = 'active'
    AND s.verification_status = 'approved'
  )
  INTO v_visible
  FROM public.products AS p
  JOIN public.stores AS s ON s.id = p.store_id
  WHERE p.id = NEW.product_id
  FOR SHARE OF p, s;

  IF COALESCE(v_visible, FALSE) = FALSE THEN
    RAISE EXCEPTION 'Product is not approved for public sale'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS order_items_require_visible_catalog ON public.order_items;
CREATE TRIGGER order_items_require_visible_catalog
  BEFORE INSERT OR UPDATE OF product_id ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_order_item_catalog_visibility();

ALTER FUNCTION public.enforce_order_item_catalog_visibility()
  SET search_path = pg_catalog, public, pg_temp;
REVOKE EXECUTE ON FUNCTION public.enforce_order_item_catalog_visibility()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_order_item_catalog_visibility()
  TO anon, authenticated, service_role;
