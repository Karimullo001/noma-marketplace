-- NOMA Phase 1: Production hardening
-- Apply only to a dedicated staging Supabase project first. Do not run on Production
-- until the staging smoke tests and rollback checklist in docs/PHASE1_REMEDIATION.md pass.

BEGIN;

-- Public schema must not be writable by API roles. The migration owner retains ownership.
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;

-- Secure defaults for future migrations. Both roles were found in pg_default_acl
-- with broad API-role privileges. New public objects must be explicitly granted.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- Every SECURITY DEFINER routine is server-only by default.
-- The three tiny identity helpers remain callable because RLS policies use them.
DO $$
DECLARE
  fn RECORD;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public', fn.signature);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.signature);
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_seller() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_store_id() TO anon, authenticated, service_role;

-- Stop browser/API roles from directly mutating authoritative marketplace records.
-- All seller/admin writes already go through server routes using service_role.
REVOKE INSERT, UPDATE, DELETE ON public.stores FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.products FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.product_variants FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.orders FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM PUBLIC, anon, authenticated;

-- Column-level grants survive a table-level REVOKE. Remove direct INSERT/UPDATE
-- column grants for browser roles on every protected table as well.
DO $$
DECLARE
  col_grant RECORD;
BEGIN
  FOR col_grant IN
    SELECT table_name, column_name, grantee, privilege_type
    FROM information_schema.column_privileges
    WHERE table_schema = 'public'
      AND table_name IN ('profiles', 'stores', 'products', 'product_variants', 'orders')
      AND grantee IN ('anon', 'authenticated')
      AND privilege_type IN ('INSERT', 'UPDATE')
  LOOP
    EXECUTE format(
      'REVOKE %s (%I) ON TABLE public.%I FROM %I',
      col_grant.privilege_type,
      col_grant.column_name,
      col_grant.table_name,
      col_grant.grantee
    );
  END LOOP;
END $$;

-- Only non-system-owned profile fields remain directly editable by signed-in users.
GRANT UPDATE (full_name, avatar_url, clothing_sizes) ON public.profiles TO authenticated;

-- Public visibility requires both seller verification and product moderation.
DROP POLICY IF EXISTS "Public read active stores" ON public.stores;
CREATE POLICY "Public read verified active stores"
  ON public.stores FOR SELECT
  USING (
    (status = 'active' AND verification_status = 'approved')
    OR seller_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Public reads live products from active stores" ON public.products;
CREATE POLICY "Public reads approved products from verified stores"
  ON public.products FOR SELECT
  USING (
    (
      is_active = TRUE
      AND is_archived = FALSE
      AND moderation_status = 'approved'
      AND hidden_due_to_reports = FALSE
      AND EXISTS (
        SELECT 1
        FROM public.stores s
        WHERE s.id = products.store_id
          AND s.status = 'active'
          AND s.verification_status = 'approved'
      )
    )
    OR store_id = public.current_store_id()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Public reads variants of visible products" ON public.product_variants;
CREATE POLICY "Public reads variants of approved products"
  ON public.product_variants FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.products p
      JOIN public.stores s ON s.id = p.store_id
      WHERE p.id = product_variants.product_id
        AND p.is_active = TRUE
        AND p.is_archived = FALSE
        AND p.moderation_status = 'approved'
        AND p.hidden_due_to_reports = FALSE
        AND s.status = 'active'
        AND s.verification_status = 'approved'
    )
    OR EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_variants.product_id
        AND p.store_id = public.current_store_id()
    )
    OR public.is_admin()
  );

-- Fix the correlated self-comparison in the seller store UPDATE policy.
DROP POLICY IF EXISTS "Seller update own store" ON public.stores;
CREATE POLICY "Seller update own store"
  ON public.stores FOR UPDATE
  USING (seller_id = auth.uid() OR public.is_admin())
  WITH CHECK (
    (seller_id = auth.uid() AND status = (
      SELECT s.status FROM public.stores AS s WHERE s.id = stores.id
    ))
    OR public.is_admin()
  );

-- Keep the legacy status column and the newer order_status state machine in sync
-- until the application is migrated to a single canonical order-state field.
CREATE OR REPLACE FUNCTION public.sync_order_status_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Accept explicit v2 order_status on insert; otherwise derive it from legacy status.
    IF NEW.order_status IS DISTINCT FROM 'awaiting_seller' THEN
      NEW.status := CASE NEW.order_status
        WHEN 'created' THEN 'pending'
        WHEN 'awaiting_seller' THEN 'pending'
        WHEN 'accepted' THEN 'accepted'
        WHEN 'rejected' THEN 'rejected'
        WHEN 'expired' THEN 'cancelled'
        WHEN 'cancelled' THEN 'cancelled'
        WHEN 'preparing' THEN 'preparing'
        WHEN 'out_for_delivery' THEN 'shipped'
        WHEN 'ready_for_pickup' THEN 'ready'
        WHEN 'delivered' THEN 'delivered'
        WHEN 'picked_up' THEN 'delivered'
        WHEN 'completed' THEN 'delivered'
        ELSE NEW.status
      END;
    ELSIF NEW.status IS DISTINCT FROM 'pending' THEN
      NEW.order_status := CASE NEW.status
        WHEN 'pending' THEN 'awaiting_seller'
        WHEN 'accepted' THEN 'accepted'
        WHEN 'rejected' THEN 'rejected'
        WHEN 'preparing' THEN 'preparing'
        WHEN 'ready' THEN 'ready_for_pickup'
        WHEN 'shipped' THEN 'out_for_delivery'
        WHEN 'delivered' THEN 'completed'
        WHEN 'cancelled' THEN 'cancelled'
        ELSE NEW.order_status
      END;
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.order_status := CASE NEW.status
      WHEN 'pending' THEN 'awaiting_seller'
      WHEN 'accepted' THEN 'accepted'
      WHEN 'rejected' THEN 'rejected'
      WHEN 'preparing' THEN 'preparing'
      WHEN 'ready' THEN 'ready_for_pickup'
      WHEN 'shipped' THEN 'out_for_delivery'
      WHEN 'delivered' THEN 'completed'
      WHEN 'cancelled' THEN 'cancelled'
      ELSE NEW.order_status
    END;
  ELSIF NEW.order_status IS DISTINCT FROM OLD.order_status THEN
    NEW.status := CASE NEW.order_status
      WHEN 'created' THEN 'pending'
      WHEN 'awaiting_seller' THEN 'pending'
      WHEN 'accepted' THEN 'accepted'
      WHEN 'rejected' THEN 'rejected'
      WHEN 'expired' THEN 'cancelled'
      WHEN 'cancelled' THEN 'cancelled'
      WHEN 'preparing' THEN 'preparing'
      WHEN 'out_for_delivery' THEN 'shipped'
      WHEN 'ready_for_pickup' THEN 'ready'
      WHEN 'delivered' THEN 'delivered'
      WHEN 'picked_up' THEN 'delivered'
      WHEN 'completed' THEN 'delivered'
      ELSE NEW.status
    END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_sync_status_columns ON public.orders;
CREATE TRIGGER trg_orders_sync_status_columns
  BEFORE INSERT OR UPDATE OF status, order_status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.sync_order_status_columns();

-- Timestamps are absolute instants. Do not cast a Tashkent wall-clock timestamp
-- into timestamptz while the database session timezone is UTC.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT n.nspname AS schema_name, cl.relname AS table_name, a.attname AS column_name
    FROM pg_attrdef d
    JOIN pg_class cl ON cl.oid = d.adrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    JOIN pg_attribute a ON a.attrelid = cl.oid AND a.attnum = d.adnum
    WHERE n.nspname = 'public'
      AND a.atttypid = 'timestamptz'::regtype
      AND pg_get_expr(d.adbin, d.adrelid) ILIKE '%timezone%Asia/Tashkent%now%'
  LOOP
    EXECUTE format(
      'ALTER TABLE %I.%I ALTER COLUMN %I SET DEFAULT NOW()',
      c.schema_name, c.table_name, c.column_name
    );
  END LOOP;
END $;

-- Repair existing SECURITY DEFINER functions that wrote Tashkent wall-clock
-- values into timestamptz columns. Keep presentation-only "AT TIME ZONE"
-- expressions (for displaying local time) unchanged.
DO $
DECLARE
  fn RECORD;
  v_definition TEXT;
BEGIN
  FOR fn IN
    SELECT p.oid, pg_get_functiondef(p.oid) AS definition
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND pg_get_functiondef(p.oid) ILIKE '%timezone(''Asia/Tashkent'',%'
  LOOP
    v_definition := regexp_replace(
      fn.definition,
      'timezone\(''Asia/Tashkent'',[[:space:]]*now\(\)\)',
      'now()',
      'gi'
    );
    IF v_definition IS DISTINCT FROM fn.definition THEN
      EXECUTE v_definition;
    END IF;
  END LOOP;
END $;

-- Payment notifications use the existing payment bot; make the database enum/check agree.
ALTER TABLE public.notifications_outbox
  DROP CONSTRAINT IF EXISTS notifications_outbox_bot_type_check;
ALTER TABLE public.notifications_outbox
  ADD CONSTRAINT notifications_outbox_bot_type_check
  CHECK (bot_type IN ('customer', 'seller', 'admin', 'payment'));

-- The worker claims rows as "processing"; "sending" was not an allowed status.
CREATE OR REPLACE FUNCTION public.claim_outbox_batch(
  p_limit INT DEFAULT 20,
  p_lease_seconds INT DEFAULT 60
)
RETURNS SETOF public.notifications_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_limit < 1 OR p_limit > 100 OR p_lease_seconds < 5 OR p_lease_seconds > 900 THEN
    RAISE EXCEPTION 'Invalid outbox claim parameters';
  END IF;

  -- A worker that crashed on its final leased attempt must not leave the row
  -- processing forever.
  UPDATE public.notifications_outbox
  SET status = 'dead',
      locked_until = NULL,
      last_error = COALESCE(last_error, 'Maximum attempts reached after an expired worker lease'),
      updated_at = NOW()
  WHERE status = 'processing'
    AND locked_until IS NOT NULL
    AND locked_until < NOW()
    AND attempts >= max_attempts;

  RETURN QUERY
  WITH picked AS (
    SELECT id
    FROM public.notifications_outbox
    WHERE status IN ('pending', 'failed', 'processing')
      AND attempts < max_attempts
      AND next_attempt_at <= NOW()
      AND deliver_after <= NOW()
      AND (locked_until IS NULL OR locked_until < NOW())
    ORDER BY next_attempt_at ASC, created_at ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.notifications_outbox o
  SET status = 'processing',
      attempts = o.attempts + 1,
      locked_until = NOW() + make_interval(secs => p_lease_seconds),
      updated_at = NOW()
  FROM picked
  WHERE o.id = picked.id
  RETURNING o.*;
END;
$$;

-- Atomic cross-instance rate limiting: read/modify/write is one database statement.
CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_key TEXT,
  p_max_attempts INT,
  p_window_seconds INT,
  p_lockout_seconds INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_attempts INT;
  v_locked_until TIMESTAMPTZ;
  v_window_started_at TIMESTAMPTZ;
  v_allowed BOOLEAN;
BEGIN
  IF p_key IS NULL OR length(p_key) = 0
     OR p_max_attempts < 1 OR p_window_seconds < 1 OR p_lockout_seconds < 1 THEN
    RAISE EXCEPTION 'Invalid rate limit parameters';
  END IF;

  INSERT INTO public.auth_rate_limits (key, attempts, window_started_at, locked_until)
  VALUES (p_key, 1, v_now, NULL)
  ON CONFLICT (key) DO UPDATE
  SET attempts = CASE
        WHEN public.auth_rate_limits.locked_until > v_now
          THEN public.auth_rate_limits.attempts
        WHEN public.auth_rate_limits.window_started_at
             + make_interval(secs => p_window_seconds) <= v_now
          THEN 1
        ELSE public.auth_rate_limits.attempts + 1
      END,
      window_started_at = CASE
        WHEN public.auth_rate_limits.locked_until > v_now
          THEN public.auth_rate_limits.window_started_at
        WHEN public.auth_rate_limits.window_started_at
             + make_interval(secs => p_window_seconds) <= v_now
          THEN v_now
        ELSE public.auth_rate_limits.window_started_at
      END,
      locked_until = CASE
        WHEN public.auth_rate_limits.locked_until > v_now
          THEN public.auth_rate_limits.locked_until
        WHEN (
          CASE
            WHEN public.auth_rate_limits.window_started_at
                 + make_interval(secs => p_window_seconds) <= v_now THEN 1
            ELSE public.auth_rate_limits.attempts + 1
          END
        ) > p_max_attempts
          THEN v_now + make_interval(secs => p_lockout_seconds)
        ELSE NULL
      END
  RETURNING attempts, window_started_at, locked_until
  INTO v_attempts, v_window_started_at, v_locked_until;

  v_allowed := (v_locked_until IS NULL OR v_locked_until <= v_now)
               AND v_attempts <= p_max_attempts;

  RETURN jsonb_build_object(
    'allowed', v_allowed,
    'remaining', GREATEST(0, p_max_attempts - v_attempts),
    'locked_until', v_locked_until,
    'window_started_at', v_window_started_at
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, INT, INT, INT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, INT, INT, INT)
  TO service_role;


-- Admin Telegram linking is separate from seller/customer linking and is only
-- invoked by the allow-listed admin bot webhook using the service-role client.
CREATE OR REPLACE FUNCTION public.redeem_admin_telegram_link_code(
  p_code_hash TEXT,
  p_chat_id TEXT,
  p_telegram_id TEXT,
  p_telegram_username TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_link RECORD;
  v_profile RECORD;
BEGIN
  IF p_telegram_id IS NULL OR p_chat_id IS NULL OR p_telegram_id <> p_chat_id THEN
    RETURN jsonb_build_object('success', false, 'message', 'Admin botni private chat orqali ulang.');
  END IF;

  SELECT * INTO v_link
  FROM public.telegram_link_codes
  WHERE code_hash = p_code_hash AND role = 'admin'
  FOR UPDATE;

  IF NOT FOUND OR v_link.is_used OR v_link.expires_at <= NOW() THEN
    RETURN jsonb_build_object('success', false, 'message', 'Ulash kodi noto''g''ri, ishlatilgan yoki muddati tugagan.');
  END IF;

  SELECT id, role, is_suspended, full_name, telegram_id
  INTO v_profile
  FROM public.profiles
  WHERE id = v_link.user_id
  FOR UPDATE;

  IF NOT FOUND OR v_profile.role <> 'admin' OR v_profile.is_suspended THEN
    RETURN jsonb_build_object('success', false, 'message', 'Admin profili faol emas.');
  END IF;

  IF v_profile.telegram_id IS NOT NULL AND v_profile.telegram_id <> p_telegram_id THEN
    RETURN jsonb_build_object('success', false, 'message', 'Admin profili boshqa Telegram akkauntga ulangan.');
  END IF;

  UPDATE public.telegram_link_codes
  SET is_used = TRUE, used_at = NOW()
  WHERE id = v_link.id;

  UPDATE public.profiles
  SET telegram_id = p_telegram_id,
      telegram_chat_id = p_chat_id,
      telegram_username = COALESCE(p_telegram_username, telegram_username),
      updated_at = NOW()
  WHERE id = v_profile.id;

  RETURN jsonb_build_object(
    'success', true,
    'full_name', v_profile.full_name,
    'message', 'Admin Telegram akkaunti muvaffaqiyatli ulandi.'
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.redeem_admin_telegram_link_code(TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_admin_telegram_link_code(TEXT, TEXT, TEXT, TEXT)
  TO service_role;

COMMIT;
