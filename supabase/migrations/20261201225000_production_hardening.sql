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

-- The connected migration owner cannot change supabase_admin's defaults:
-- it is not a member of that role. This must be reviewed by the platform owner
-- or a role member separately; do not grant role membership just for this migration.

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
END $$;

-- Repair existing SECURITY DEFINER functions that wrote Tashkent wall-clock
-- values into timestamptz columns. Keep presentation-only "AT TIME ZONE"
-- expressions (for displaying local time) unchanged.
DO $$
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
      AND (
        pg_get_functiondef(p.oid) ILIKE '%timezone(''Asia/Tashkent'',%'
        OR pg_get_functiondef(p.oid) ILIKE '%timezone(''Asia/Tashkent''::text,%'
      )
  LOOP
    v_definition := regexp_replace(
      fn.definition,
      'timezone\(''Asia/Tashkent''(::text)?,[[:space:]]*now\(\)\)',
      'now()',
      'gi'
    );
    IF v_definition IS DISTINCT FROM fn.definition THEN
      EXECUTE v_definition;
    END IF;
  END LOOP;
END $$;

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

-- Checkout integrity: allow the explicitly supported card-on-delivery method.
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method = ANY (ARRAY[
    'cash_on_delivery'::text,
    'card_on_delivery'::text,
    'click'::text,
    'payme'::text
  ]));

ALTER TABLE public.payment_records DROP CONSTRAINT IF EXISTS payment_records_provider_check;
ALTER TABLE public.payment_records
  ADD CONSTRAINT payment_records_provider_check
  CHECK (provider = ANY (ARRAY[
    'cash_on_delivery'::text,
    'card_on_delivery'::text,
    'click'::text,
    'payme'::text
  ]));

-- The legacy schema allowed only unpaid/pending/paid/refunded, while the
-- implemented payment state machine uses these additional explicit states.
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_status_check
  CHECK (payment_status = ANY (ARRAY[
    'unpaid'::text,
    'pending'::text,
    'paid'::text,
    'awaiting_confirmation'::text,
    'pay_on_delivery'::text,
    'pay_at_store'::text,
    'paid_to_seller'::text,
    'disputed'::text,
    'refunded'::text
  ]));

-- Rebuild checkout with authoritative moderation, stock reservation, geolocation,
-- delivery-zone pricing and immutable order totals. All cart/order/stock mutations
-- execute in one Postgres transaction.

-- Store coordinates must be an all-or-nothing, in-range pair. A verified
-- location without coordinates is invalid; coordinates may exist as unverified
-- until an administrator explicitly confirms them.
ALTER TABLE public.stores
  DROP CONSTRAINT IF EXISTS stores_location_coordinates_check;
ALTER TABLE public.stores
  ADD CONSTRAINT stores_location_coordinates_check
  CHECK (
    (
      lat IS NULL
      AND lng IS NULL
      AND location_verified_at IS NULL
    )
    OR (
      lat IS NOT NULL
      AND lng IS NOT NULL
      AND lat BETWEEN -90 AND 90
      AND lng BETWEEN -180 AND 180
    )
  );

-- The order items are inserted only after the order is created. Replace the
-- checkout function above with a safe two-pass implementation so each item
-- receives its exact order_id and no temporary NULL foreign key is used.
CREATE OR REPLACE FUNCTION public.checkout_cart(
  p_customer_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_delivery_city TEXT,
  p_delivery_address TEXT,
  p_delivery_notes TEXT DEFAULT NULL,
  p_payment_method TEXT DEFAULT 'cash_on_delivery'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $checkout$
DECLARE
  v_cart_id UUID;
  v_checkout_group_id UUID := gen_random_uuid();
  v_store_rec RECORD;
  v_item RECORD;
  v_order_id UUID;
  v_order_number TEXT;
  v_subtotal NUMERIC(14,2);
  v_unit_price NUMERIC(14,2);
  v_delivery_fee NUMERIC(14,2);
  v_total NUMERIC(14,2);
  v_distance_km NUMERIC(10,2);
  v_zone_fee NUMERIC(14,2);
  v_coords TEXT[];
  v_customer_lat DOUBLE PRECISION;
  v_customer_lng DOUBLE PRECISION;
  v_created_orders JSONB := '[]'::jsonb;
  v_item_count INTEGER := 0;
BEGIN
  IF p_customer_id IS NULL OR NULLIF(TRIM(p_customer_name), '') IS NULL
     OR NULLIF(TRIM(p_customer_phone), '') IS NULL OR NULLIF(TRIM(p_delivery_city), '') IS NULL
     OR NULLIF(TRIM(p_delivery_address), '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Buyurtma ma''lumotlari to''liq emas.');
  END IF;

  IF p_payment_method NOT IN ('cash_on_delivery', 'card_on_delivery') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Tanlangan to''lov usuli hozircha qo''llab-quvvatlanmaydi.');
  END IF;

  v_coords := regexp_match(
    p_delivery_address,
    '[[]Xarita:[[:space:]]*(-?[0-9]+([.][0-9]+)?),[[:space:]]*(-?[0-9]+([.][0-9]+)?)[]]'
  );
  IF v_coords IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Yetkazib berish manzilini xaritada belgilang.');
  END IF;
  v_customer_lat := v_coords[1]::DOUBLE PRECISION;
  v_customer_lng := v_coords[3]::DOUBLE PRECISION;
  IF v_customer_lat < -90 OR v_customer_lat > 90 OR v_customer_lng < -180 OR v_customer_lng > 180 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Xarita koordinatalari noto''g''ri.');
  END IF;

  SELECT id INTO v_cart_id
  FROM public.carts
  WHERE user_id = p_customer_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Savat topilmadi.');
  END IF;

  SELECT COUNT(*) INTO v_item_count FROM public.cart_items WHERE cart_id = v_cart_id;
  IF v_item_count = 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Savatingiz bo''sh.');
  END IF;

  FOR v_item IN
    SELECT ci.quantity,pv.id AS variant_id,pv.stock_quantity,COALESCE(pv.reserved,0) AS reserved,
      pv.size,pv.color,p.id AS product_id,p.name AS product_name,p.is_active,p.is_archived,
      p.moderation_status,p.hidden_due_to_reports,s.status AS store_status,s.verification_status
    FROM public.cart_items ci
    JOIN public.product_variants pv ON pv.id=ci.variant_id
    JOIN public.products p ON p.id=ci.product_id
    JOIN public.stores s ON s.id=p.store_id
    WHERE ci.cart_id=v_cart_id
    ORDER BY pv.id
    FOR UPDATE OF pv
  LOOP
    IF v_item.store_status <> 'active' OR v_item.verification_status <> 'approved'
       OR v_item.is_active = FALSE OR v_item.is_archived = TRUE
       OR v_item.moderation_status <> 'approved' OR v_item.hidden_due_to_reports = TRUE THEN
      RAISE EXCEPTION 'Mahsulot "%" hozirda sotuvga ruxsat etilmagan.',v_item.product_name;
    END IF;
    IF v_item.stock_quantity-v_item.reserved < v_item.quantity THEN
      RAISE EXCEPTION 'Mahsulot "%" uchun bo''sh zaxira yetarli emas.',v_item.product_name;
    END IF;
  END LOOP;

  FOR v_store_rec IN
    SELECT DISTINCT s.id AS store_id,s.seller_id,s.name AS store_name,s.lat,s.lng,
      s.location_verified_at,s.delivery_mode,s.max_delivery_km,s.delivery_fee_zones,s.free_delivery_over_uzs
    FROM public.cart_items ci
    JOIN public.products p ON p.id=ci.product_id
    JOIN public.stores s ON s.id=p.store_id
    WHERE ci.cart_id=v_cart_id
    ORDER BY s.id
  LOOP
    IF v_store_rec.delivery_mode='pickup_only' THEN
      RAISE EXCEPTION 'Do''kon "%" faqat olib ketish xizmatini taklif qiladi.',v_store_rec.store_name;
    END IF;
    IF v_store_rec.lat IS NULL OR v_store_rec.lng IS NULL OR v_store_rec.location_verified_at IS NULL THEN
      RAISE EXCEPTION 'Do''kon "%" manzili administrator tomonidan xaritada tasdiqlanmagan.',v_store_rec.store_name;
    END IF;

    v_distance_km := 6371 * ACOS(LEAST(1,GREATEST(-1,
      COS(RADIANS(v_store_rec.lat))*COS(RADIANS(v_customer_lat))*COS(RADIANS(v_customer_lng-v_store_rec.lng))+
      SIN(RADIANS(v_store_rec.lat))*SIN(RADIANS(v_customer_lat))
    )));
    IF v_distance_km > COALESCE(v_store_rec.max_delivery_km,15) THEN
      RAISE EXCEPTION 'Sizning manzilingiz "%" do''konining yetkazib berish hududidan tashqarida (%.2f km).',
        v_store_rec.store_name,v_distance_km;
    END IF;

    v_subtotal:=0;
    v_order_number:='NOM-'||UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text,'-',''),1,8));

    -- Calculate totals first; all variants remain locked from the validation pass.
    FOR v_item IN
      SELECT ci.quantity,pv.id AS variant_id,pv.size,pv.color,p.id AS product_id,
        p.name AS product_name,p.base_price,p.discount_price,p.images
      FROM public.cart_items ci
      JOIN public.product_variants pv ON pv.id=ci.variant_id
      JOIN public.products p ON p.id=ci.product_id
      WHERE ci.cart_id=v_cart_id AND p.store_id=v_store_rec.store_id
      ORDER BY pv.id
    LOOP
      v_unit_price:=COALESCE(v_item.discount_price,v_item.base_price);
      v_subtotal:=v_subtotal+(v_unit_price*v_item.quantity);
    END LOOP;

    IF v_distance_km<=3 THEN
      v_zone_fee:=COALESCE((v_store_rec.delivery_fee_zones->>'0_3')::NUMERIC,10000);
    ELSIF v_distance_km<=7 THEN
      v_zone_fee:=COALESCE((v_store_rec.delivery_fee_zones->>'3_7')::NUMERIC,15000);
    ELSE
      v_zone_fee:=COALESCE((v_store_rec.delivery_fee_zones->>'7_plus')::NUMERIC,25000);
    END IF;
    v_delivery_fee:=CASE
      WHEN v_store_rec.free_delivery_over_uzs IS NOT NULL AND v_subtotal>=v_store_rec.free_delivery_over_uzs THEN 0
      ELSE v_zone_fee
    END;
    v_total:=v_subtotal+v_delivery_fee;

    INSERT INTO public.orders(
      order_number,checkout_group_id,customer_id,store_id,status,subtotal,delivery_fee,total_amount,
      payment_method,payment_status,customer_name,customer_phone,delivery_city,delivery_address,delivery_notes
    ) VALUES(
      v_order_number,v_checkout_group_id,p_customer_id,v_store_rec.store_id,'pending',v_subtotal,
      v_delivery_fee,v_total,p_payment_method,'pay_on_delivery',p_customer_name,p_customer_phone,
      p_delivery_city,p_delivery_address,p_delivery_notes
    ) RETURNING id INTO v_order_id;

    FOR v_item IN
      SELECT ci.quantity,pv.id AS variant_id,pv.size,pv.color,p.id AS product_id,
        p.name AS product_name,p.base_price,p.discount_price,p.images
      FROM public.cart_items ci
      JOIN public.product_variants pv ON pv.id=ci.variant_id
      JOIN public.products p ON p.id=ci.product_id
      WHERE ci.cart_id=v_cart_id AND p.store_id=v_store_rec.store_id
      ORDER BY pv.id
    LOOP
      v_unit_price:=COALESCE(v_item.discount_price,v_item.base_price);
      UPDATE public.product_variants
      SET stock_quantity=stock_quantity-v_item.quantity
      WHERE id=v_item.variant_id AND stock_quantity-COALESCE(reserved,0)>=v_item.quantity;
      IF NOT FOUND THEN RAISE EXCEPTION 'Mahsulot "%" zaxirasi checkout vaqtida o''zgardi.',v_item.product_name; END IF;

      UPDATE public.products SET sales_count=sales_count+v_item.quantity WHERE id=v_item.product_id;

      INSERT INTO public.order_items(
        order_id,product_id,variant_id,product_name,product_image,size,color,unit_price,quantity,total_price
      ) VALUES(
        v_order_id,v_item.product_id,v_item.variant_id,v_item.product_name,
        CASE WHEN COALESCE(jsonb_array_length(v_item.images),0)>0 THEN v_item.images->>0 ELSE NULL END,
        v_item.size,v_item.color,v_unit_price,v_item.quantity,v_unit_price*v_item.quantity
      );
    END LOOP;

    INSERT INTO public.deliveries(order_id,delivery_fee) VALUES(v_order_id,v_delivery_fee);
    INSERT INTO public.payment_records(order_id,provider,amount,currency,status)
      VALUES(v_order_id,p_payment_method,v_total,'UZS','unpaid');
    INSERT INTO public.notifications(user_id,title,message,type,link)
      VALUES(v_store_rec.seller_id,'Yangi buyurtma: '||v_order_number,
        p_customer_name||' sizning do''koningizdan yangi buyurtma berdi.','order','/sotuvchi/buyurtmalar');

    v_created_orders:=v_created_orders||jsonb_build_object(
      'id',v_order_id,'order_id',v_order_id,'order_number',v_order_number,
      'store_id',v_store_rec.store_id,'store_name',v_store_rec.store_name,
      'subtotal',v_subtotal,'delivery_fee',v_delivery_fee,'total_amount',v_total,
      'distance_km',ROUND(v_distance_km,2)
    );
  END LOOP;

  DELETE FROM public.cart_items WHERE cart_id=v_cart_id;
  RETURN jsonb_build_object('success',true,'checkout_group_id',v_checkout_group_id,'orders',v_created_orders);
EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE = 'P0001' THEN
    -- Explicit business-rule failures (stock, moderation, delivery area) are safe to show.
    RETURN jsonb_build_object('success',false,'message',SQLERRM);
  END IF;

  -- Do not expose SQL, schema, or constraint details to the customer.
  RAISE WARNING 'Checkout transaction failed with SQLSTATE %', SQLSTATE;
  RETURN jsonb_build_object(
    'success',false,
    'code','checkout_failed',
    'message','Buyurtmani rasmiylashtirishda ichki xatolik yuz berdi. Savatingiz saqlab qolindi; qayta urinib ko''ring.'
  );
END;
$checkout$;

CREATE TABLE IF NOT EXISTS public.checkout_idempotency (
  customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(customer_id,idempotency_key),
  CHECK (length(idempotency_key) BETWEEN 16 AND 128)
);
CREATE INDEX IF NOT EXISTS checkout_idempotency_created_idx ON public.checkout_idempotency(created_at);
ALTER TABLE public.checkout_idempotency ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkout_idempotency FROM PUBLIC, anon, authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.checkout_idempotency TO service_role;

CREATE OR REPLACE FUNCTION public.checkout_cart_idempotent(
  p_idempotency_key TEXT,
  p_customer_id UUID,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_delivery_city TEXT,
  p_delivery_address TEXT,
  p_delivery_notes TEXT DEFAULT NULL,
  p_payment_method TEXT DEFAULT 'cash_on_delivery'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $checkout$
DECLARE
  v_hash TEXT;
  v_saved_hash TEXT;
  v_saved_response JSONB;
  v_response JSONB;
BEGIN
  IF p_idempotency_key IS NULL OR length(p_idempotency_key)<16 OR length(p_idempotency_key)>128 THEN
    RETURN jsonb_build_object('success',false,'code','invalid_idempotency_key','message','Checkout qayta yuborish kaliti noto''g''ri.');
  END IF;

  v_hash:=md5(concat_ws(chr(31),p_customer_name,p_customer_phone,p_delivery_city,p_delivery_address,p_delivery_notes,p_payment_method));

  INSERT INTO public.checkout_idempotency(customer_id,idempotency_key,request_hash)
  VALUES(p_customer_id,p_idempotency_key,v_hash)
  ON CONFLICT(customer_id,idempotency_key) DO NOTHING;

  SELECT request_hash,response INTO v_saved_hash,v_saved_response
  FROM public.checkout_idempotency
  WHERE customer_id=p_customer_id AND idempotency_key=p_idempotency_key
  FOR UPDATE;

  IF v_saved_hash IS DISTINCT FROM v_hash THEN
    RETURN jsonb_build_object('success',false,'code','idempotency_key_reused','message','Bir xil checkout kaliti boshqa buyurtma ma''lumotlari bilan qayta ishlatildi. Sahifani yangilab qayta urinib ko''ring.');
  END IF;

  IF v_saved_response IS NOT NULL THEN
    RETURN v_saved_response||jsonb_build_object('idempotent_replay',true);
  END IF;

  v_response:=public.checkout_cart(
    p_customer_id,p_customer_name,p_customer_phone,p_delivery_city,p_delivery_address,p_delivery_notes,p_payment_method
  );

  IF COALESCE((v_response->>'success')::BOOLEAN,FALSE) IS NOT TRUE THEN
    DELETE FROM public.checkout_idempotency
    WHERE customer_id=p_customer_id AND idempotency_key=p_idempotency_key;
    RETURN v_response;
  END IF;

  UPDATE public.checkout_idempotency
  SET response=v_response
  WHERE customer_id=p_customer_id AND idempotency_key=p_idempotency_key;

  RETURN v_response;
END;
$checkout$;

REVOKE EXECUTE ON FUNCTION public.checkout_cart(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_cart(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT)
  TO service_role;
REVOKE EXECUTE ON FUNCTION public.checkout_cart_idempotent(TEXT,UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_cart_idempotent(TEXT,UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT)
  TO service_role;


-- AI usage needs a real subscription-period boundary. Without this, monthly_used
-- would remain exhausted forever after the first subscription period.
ALTER TABLE public.look_usage
  ADD COLUMN IF NOT EXISTS billing_period_end TIMESTAMPTZ;

-- Preserve current-period usage while seeding the balance period for existing
-- linked subscribers. New accounts will be initialized by consume_look().
UPDATE public.ai_look_balances AS b
SET monthly_period_end = s.period_end,
    updated_at = NOW()
FROM public.profiles AS p
JOIN public.subscriptions AS s
  ON s.owner_type = 'user'
 AND s.owner_id = p.telegram_id
 AND s.kind = 'ai_plan'
 AND s.status IN ('active', 'grace')
WHERE p.telegram_id IS NOT NULL
  AND b.telegram_id = 'user:' || p.id::text
  AND b.monthly_period_end IS NULL;

-- Replace the old five-argument RPC. The API passes the active subscription
-- period_end so the balance is reset exactly once per billing period.
DROP FUNCTION IF EXISTS public.consume_look(TEXT,TEXT,INT,INT,TEXT);

CREATE OR REPLACE FUNCTION public.consume_look(
  p_telegram_id TEXT,
  p_plan TEXT,
  p_monthly_limit INT,
  p_daily_cap INT,
  p_model TEXT DEFAULT 'gpt-4o-mini',
  p_period_end TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $ai_consume$
DECLARE
  v_bal RECORD;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Tashkent')::date;
  v_daily INT;
  v_chosen TEXT;
  v_usage_id UUID;
BEGIN
  IF NULLIF(BTRIM(p_telegram_id), '') IS NULL
     OR COALESCE(p_monthly_limit, 0) < 0
     OR COALESCE(p_daily_cap, 0) < 0 THEN
    RETURN jsonb_build_object('success', false, 'reason', 'invalid_quota_request');
  END IF;

  IF p_monthly_limit > 0 AND p_period_end IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'subscription_period_missing');
  END IF;

  INSERT INTO public.ai_look_balances (telegram_id)
  VALUES (p_telegram_id)
  ON CONFLICT (telegram_id) DO NOTHING;

  SELECT *
  INTO v_bal
  FROM public.ai_look_balances
  WHERE telegram_id = p_telegram_id
  FOR UPDATE;

  IF p_monthly_limit > 0
     AND v_bal.monthly_period_end IS DISTINCT FROM p_period_end THEN
    UPDATE public.ai_look_balances
    SET monthly_used = 0,
        monthly_period_end = p_period_end,
        updated_at = NOW()
    WHERE telegram_id = p_telegram_id
    RETURNING * INTO v_bal;
  END IF;

  v_daily := CASE
    WHEN v_bal.daily_date = v_today THEN v_bal.daily_used
    ELSE 0
  END;

  -- Trial balance is consumed first, as defined in the product rules.
  IF v_bal.trial_remaining > 0 THEN
    UPDATE public.ai_look_balances
    SET trial_remaining = trial_remaining - 1,
        updated_at = NOW()
    WHERE telegram_id = p_telegram_id;
    v_chosen := 'trial';

  -- Paid monthly allowance is period-scoped and has a separate daily cap.
  ELSIF p_monthly_limit > 0 AND v_bal.monthly_used < p_monthly_limit THEN
    IF v_daily >= p_daily_cap THEN
      RETURN jsonb_build_object('success', false, 'reason', 'daily_cap_reached');
    END IF;

    UPDATE public.ai_look_balances
    SET monthly_used = monthly_used + 1,
        daily_used = v_daily + 1,
        daily_date = v_today,
        updated_at = NOW()
    WHERE telegram_id = p_telegram_id;
    v_chosen := 'monthly';

  -- Purchased packs are independent of monthly subscription quota.
  ELSIF v_bal.pack_remaining > 0
    AND (v_bal.pack_expires_at IS NULL OR v_bal.pack_expires_at > NOW()) THEN
    UPDATE public.ai_look_balances
    SET pack_remaining = pack_remaining - 1,
        updated_at = NOW()
    WHERE telegram_id = p_telegram_id;
    v_chosen := 'pack';

  ELSE
    RETURN jsonb_build_object('success', false, 'reason', 'limit_exhausted');
  END IF;

  INSERT INTO public.look_usage (
    telegram_id, balance_type, plan, model, billing_period_end
  )
  VALUES (
    p_telegram_id, v_chosen, p_plan, COALESCE(p_model, 'gpt-4o-mini'),
    CASE WHEN v_chosen = 'monthly' THEN p_period_end ELSE NULL END
  )
  RETURNING id INTO v_usage_id;

  RETURN jsonb_build_object(
    'success', true,
    'usage_id', v_usage_id,
    'balance_type', v_chosen
  );
END;
$ai_consume$;

CREATE OR REPLACE FUNCTION public.refund_look(p_usage_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $ai_refund$
DECLARE
  v_usage RECORD;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Tashkent')::date;
BEGIN
  SELECT *
  INTO v_usage
  FROM public.look_usage
  WHERE id = p_usage_id
    AND refunded = FALSE
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF v_usage.balance_type = 'trial' THEN
    UPDATE public.ai_look_balances
    SET trial_remaining = trial_remaining + 1,
        updated_at = NOW()
    WHERE telegram_id = v_usage.telegram_id;

  ELSIF v_usage.balance_type = 'monthly' THEN
    -- Do not decrement a newly renewed period for a failure from the previous
    -- period. Daily usage is decremented only on the same Tashkent calendar day.
    UPDATE public.ai_look_balances
    SET monthly_used = GREATEST(0, monthly_used - 1),
        daily_used = CASE
          WHEN daily_date = v_today THEN GREATEST(0, daily_used - 1)
          ELSE daily_used
        END,
        updated_at = NOW()
    WHERE telegram_id = v_usage.telegram_id
      AND monthly_period_end IS NOT DISTINCT FROM v_usage.billing_period_end;

  ELSIF v_usage.balance_type = 'pack' THEN
    UPDATE public.ai_look_balances
    SET pack_remaining = pack_remaining + 1,
        updated_at = NOW()
    WHERE telegram_id = v_usage.telegram_id;
  END IF;

  UPDATE public.look_usage
  SET refunded = TRUE,
      is_fallback = TRUE
  WHERE id = p_usage_id;

  RETURN TRUE;
END;
$ai_refund$;

REVOKE EXECUTE ON FUNCTION public.consume_look(TEXT,TEXT,INT,INT,TEXT,TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_look(TEXT,TEXT,INT,INT,TEXT,TIMESTAMPTZ)
  TO service_role;
REVOKE EXECUTE ON FUNCTION public.refund_look(UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_look(UUID)
  TO service_role;


-- Harden the implemented payment state machine and keep the order status and
-- payment_records ledger synchronized in the same transaction.
CREATE OR REPLACE FUNCTION public.transition_payment(
  p_order_id UUID,
  p_actor_id UUID,
  p_to_payment_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $payment_transition$
DECLARE
  v_order public.orders%ROWTYPE;
  v_actor public.profiles%ROWTYPE;
  v_seller_id UUID;
  v_allowed BOOLEAN := FALSE;
  v_payment_record_status TEXT;
  v_updated_payment_record BOOLEAN := FALSE;
  v_customer_chat_id TEXT;
BEGIN
  IF p_order_id IS NULL OR p_actor_id IS NULL OR p_to_payment_status NOT IN (
    'unpaid',
    'awaiting_confirmation',
    'pay_on_delivery',
    'pay_at_store',
    'paid_to_seller',
    'disputed',
    'refunded'
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'invalid_request', 'message', 'To''lov so''rovi noto''g''ri.');
  END IF;

  SELECT *
  INTO v_actor
  FROM public.profiles
  WHERE id = p_actor_id;

  IF NOT FOUND OR COALESCE(v_actor.is_suspended, FALSE) THEN
    RETURN jsonb_build_object('success', false, 'code', 'actor_unavailable', 'message', 'Foydalanuvchi faol emas.');
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'order_not_found', 'message', 'Buyurtma topilmadi.');
  END IF;

  SELECT seller_id
  INTO v_seller_id
  FROM public.stores
  WHERE id = v_order.store_id;

  IF v_actor.role = 'admin' THEN
    v_allowed := TRUE;
  ELSIF v_actor.role = 'seller' AND v_seller_id = p_actor_id THEN
    v_allowed :=
      p_to_payment_status = 'disputed'
      OR (
        p_to_payment_status = 'paid_to_seller'
        AND v_order.status = 'delivered'
        AND v_order.payment_method IN ('cash_on_delivery', 'card_on_delivery')
      );
  ELSIF v_actor.role = 'customer' AND v_order.customer_id = p_actor_id THEN
    v_allowed := p_to_payment_status IN ('awaiting_confirmation', 'disputed');
  END IF;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'message', 'Ushbu to''lov amalini bajarishga ruxsat yo''q.');
  END IF;

  IF v_order.payment_status = p_to_payment_status THEN
    RETURN jsonb_build_object(
      'success', true,
      'status', p_to_payment_status,
      'idempotent_replay', true
    );
  END IF;

  v_allowed := CASE v_order.payment_status
    WHEN 'unpaid' THEN p_to_payment_status IN ('awaiting_confirmation', 'pay_on_delivery', 'pay_at_store', 'paid_to_seller')
    WHEN 'awaiting_confirmation' THEN p_to_payment_status IN ('paid_to_seller', 'disputed', 'unpaid')
    WHEN 'pay_on_delivery' THEN p_to_payment_status IN ('paid_to_seller', 'disputed')
    WHEN 'pay_at_store' THEN p_to_payment_status IN ('paid_to_seller', 'disputed')
    WHEN 'paid_to_seller' THEN p_to_payment_status IN ('disputed', 'refunded')
    WHEN 'disputed' THEN p_to_payment_status IN ('paid_to_seller', 'refunded')
    ELSE FALSE
  END;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'invalid_transition',
      'message', format('To''lov holatini %s dan %s ga o''tkazib bo''lmaydi.', v_order.payment_status, p_to_payment_status)
    );
  END IF;

  UPDATE public.orders
  SET payment_status = p_to_payment_status,
      updated_at = NOW()
  WHERE id = p_order_id;

  v_payment_record_status := CASE p_to_payment_status
    WHEN 'awaiting_confirmation' THEN 'pending'
    WHEN 'unpaid' THEN 'unpaid'
    WHEN 'paid_to_seller' THEN 'paid'
    WHEN 'refunded' THEN 'refunded'
    ELSE NULL
  END;

  IF v_payment_record_status IS NOT NULL THEN
    UPDATE public.payment_records
    SET status = v_payment_record_status,
        updated_at = NOW()
    WHERE id = (
      SELECT id
      FROM public.payment_records
      WHERE order_id = p_order_id
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    );
    v_updated_payment_record := FOUND;

    IF NOT v_updated_payment_record THEN
      INSERT INTO public.payment_records (
        order_id, provider, amount, currency, status
      )
      VALUES (
        p_order_id,
        v_order.payment_method,
        v_order.total_amount,
        'UZS',
        v_payment_record_status
      );
    END IF;
  END IF;

  -- Enqueue the customer Telegram receipt in the same transaction as the
  -- payment ledger update. The outbox worker owns delivery and retries.
  IF p_to_payment_status = 'paid_to_seller' THEN
    SELECT telegram_chat_id
    INTO v_customer_chat_id
    FROM public.profiles
    WHERE id = v_order.customer_id;

    IF NULLIF(BTRIM(v_customer_chat_id), '') IS NOT NULL THEN
      INSERT INTO public.notifications_outbox (
        bot_type, chat_id, payload, status, attempts, max_attempts,
        next_attempt_at, deliver_after, dedupe_key
      )
      VALUES (
        'customer',
        v_customer_chat_id,
        jsonb_build_object(
          'text',
          format(
            E'✅ <b>To''lov qabul qilindi</b>\nBuyurtma: <b>%s</b>\nSotuvchi to''lovni olganini tasdiqladi.',
            v_order.order_number
          ),
          'parse_mode',
          'HTML'
        ),
        'pending',
        0,
        8,
        NOW(),
        NOW(),
        'order_payment_received:' || p_order_id::text
      )
      ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, action, entity_type, entity_id, details
  )
  VALUES (
    p_actor_id,
    'payment_status_transition',
    'order',
    p_order_id::text,
    jsonb_build_object(
      'from', v_order.payment_status,
      'to', p_to_payment_status,
      'payment_record_status', v_payment_record_status,
      'order_number', v_order.order_number
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'from', v_order.payment_status,
    'to', p_to_payment_status,
    'status', p_to_payment_status,
    'idempotent_replay', false
  );
END;
$payment_transition$;

REVOKE EXECUTE ON FUNCTION public.transition_payment(UUID,UUID,TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_payment(UUID,UUID,TEXT)
  TO service_role;



-- Enforce the order/payment boundary at the database layer. The legacy
-- transition_order_status API is still used by the seller dashboard, so it
-- must not allow an unpaid online order to be marked delivered or silently
-- change the delivery price after the buyer accepted checkout.
CREATE OR REPLACE FUNCTION public.transition_order_status(
  p_order_id UUID,
  p_actor_id UUID,
  p_new_status TEXT,
  p_delivery_fee NUMERIC DEFAULT NULL,
  p_estimated_time TEXT DEFAULT NULL,
  p_delivery_method TEXT DEFAULT NULL,
  p_courier_contact TEXT DEFAULT NULL,
  p_tracking_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $order_transition$
DECLARE
  v_order public.orders%ROWTYPE;
  v_store public.stores%ROWTYPE;
  v_actor public.profiles%ROWTYPE;
  v_item RECORD;
  v_is_allowed BOOLEAN := FALSE;
  v_new_fee NUMERIC(14,2);
BEGIN
  IF p_order_id IS NULL OR p_actor_id IS NULL OR p_new_status NOT IN (
    'pending', 'accepted', 'rejected', 'preparing', 'ready', 'shipped', 'delivered', 'cancelled'
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'invalid_request', 'message', 'Buyurtma so''rovi noto''g''ri.');
  END IF;

  SELECT *
  INTO v_actor
  FROM public.profiles
  WHERE id = p_actor_id;

  IF NOT FOUND OR COALESCE(v_actor.is_suspended, FALSE) THEN
    RETURN jsonb_build_object('success', false, 'code', 'actor_unavailable', 'message', 'Foydalanuvchi faol emas.');
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'order_not_found', 'message', 'Buyurtma topilmadi.');
  END IF;

  SELECT *
  INTO v_store
  FROM public.stores
  WHERE id = v_order.store_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'store_not_found', 'message', 'Do''kon topilmadi.');
  END IF;

  IF v_actor.role = 'admin' THEN
    v_is_allowed := TRUE;
  ELSIF v_actor.role = 'seller' AND v_store.seller_id = p_actor_id THEN
    v_is_allowed :=
      (v_order.status = 'pending' AND p_new_status IN ('accepted', 'rejected'))
      OR (v_order.status = 'accepted' AND p_new_status IN ('preparing', 'cancelled'))
      OR (v_order.status = 'preparing' AND p_new_status IN ('ready', 'cancelled'))
      OR (v_order.status = 'ready' AND p_new_status IN ('shipped', 'cancelled'))
      OR (v_order.status = 'shipped' AND p_new_status = 'delivered')
      OR (v_order.status = p_new_status);
  ELSIF v_actor.role = 'customer' AND v_order.customer_id = p_actor_id THEN
    v_is_allowed :=
      (v_order.status IN ('pending', 'accepted') AND p_new_status = 'cancelled')
      OR (v_order.status = 'shipped' AND p_new_status = 'delivered');
  END IF;

  IF NOT v_is_allowed THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'message', 'Ushbu holatga o''tishga ruxsat yo''q.');
  END IF;

  IF p_new_status = 'delivered'
     AND v_order.payment_status NOT IN ('paid_to_seller', 'pay_on_delivery', 'pay_at_store') THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'payment_required',
      'message', 'Buyurtmani topshirishdan oldin to''lov holati tasdiqlanishi kerak.'
    );
  END IF;

  IF p_delivery_fee IS NOT NULL
     AND (p_delivery_fee < 0 OR p_delivery_fee > 1000000) THEN
    RETURN jsonb_build_object('success', false, 'code', 'invalid_delivery_fee', 'message', 'Yetkazish narxi noto''g''ri.');
  END IF;

  IF v_actor.role = 'seller'
     AND p_delivery_fee IS NOT NULL
     AND p_delivery_fee <> v_order.delivery_fee THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'buyer_consent_required',
      'message', 'Xaridor checkoutda tasdiqlagan yetkazish narxini sotuvchi bir tomonlama o''zgartira olmaydi.'
    );
  END IF;

  IF p_new_status IN ('rejected', 'cancelled')
     AND v_order.status NOT IN ('rejected', 'cancelled', 'delivered') THEN
    FOR v_item IN
      SELECT *
      FROM public.order_items
      WHERE order_id = v_order.id
    LOOP
      UPDATE public.product_variants
      SET stock_quantity = stock_quantity + v_item.quantity
      WHERE id = v_item.variant_id;

      UPDATE public.products
      SET sales_count = GREATEST(0, sales_count - v_item.quantity)
      WHERE id = v_item.product_id;
    END LOOP;
  END IF;

  v_new_fee := COALESCE(p_delivery_fee, v_order.delivery_fee);

  UPDATE public.orders
  SET status = p_new_status,
      delivery_fee = v_new_fee,
      total_amount = v_order.subtotal + v_new_fee,
      customer_confirmed_at = CASE
        WHEN v_order.customer_id = p_actor_id AND p_new_status = 'delivered'
          THEN NOW()
        ELSE customer_confirmed_at
      END,
      updated_at = NOW()
  WHERE id = v_order.id;

  UPDATE public.deliveries
  SET delivery_fee = v_new_fee,
      estimated_time = COALESCE(p_estimated_time, estimated_time),
      delivery_method = COALESCE(p_delivery_method, delivery_method),
      courier_contact = COALESCE(p_courier_contact, courier_contact),
      tracking_note = COALESCE(p_tracking_note, tracking_note),
      shipped_at = CASE
        WHEN p_new_status = 'shipped' AND shipped_at IS NULL THEN NOW()
        ELSE shipped_at
      END,
      delivered_at = CASE
        WHEN p_new_status = 'delivered' AND delivered_at IS NULL THEN NOW()
        ELSE delivered_at
      END
  WHERE order_id = v_order.id;

  IF v_actor.role = 'seller' AND v_order.status IS DISTINCT FROM p_new_status THEN
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_order.customer_id,
      'Buyurtma holati yangilandi: ' || v_order.order_number,
      v_store.name || ' buyurtmangiz holatini "' || p_new_status || '" ga o''zgartirdi.',
      'order',
      '/xaridor/buyurtmalar'
    );
  END IF;

  RETURN jsonb_build_object('success', true, 'status', p_new_status);
END;
$order_transition$;

REVOKE EXECUTE ON FUNCTION public.transition_order_status(UUID,UUID,TEXT,NUMERIC,TEXT,TEXT,TEXT,TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_order_status(UUID,UUID,TEXT,NUMERIC,TEXT,TEXT,TEXT,TEXT)
  TO service_role;


COMMIT;
