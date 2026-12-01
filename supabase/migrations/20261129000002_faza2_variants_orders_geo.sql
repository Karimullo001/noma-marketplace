-- FAZA 2: Variants reservation, order & payment state machines, business hours (Asia/Tashkent), store delivery & location

-- 1. product_variants & products enhancements
ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS reserved INT NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS brand_name TEXT,
  ADD COLUMN IF NOT EXISTS material TEXT,
  ADD COLUMN IF NOT EXISTS condition TEXT NOT NULL DEFAULT 'new' CHECK (condition IN ('new', 'used')),
  ADD COLUMN IF NOT EXISTS gender TEXT;

-- Safe migration: ensure every existing product has at least one variant
INSERT INTO public.product_variants (product_id, size, color, stock_quantity, reserved, active)
SELECT p.id, 'Standart', 'Standart', 0, 0, TRUE
FROM public.products p
WHERE NOT EXISTS (
  SELECT 1 FROM public.product_variants pv WHERE pv.product_id = p.id
);

CREATE TABLE IF NOT EXISTS public.variant_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  quantity INT NOT NULL CHECK (quantity > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_variant_reservations_active
  ON public.variant_reservations (expires_at)
  WHERE released_at IS NULL;

ALTER TABLE public.variant_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.variant_reservations FROM anon, authenticated;

-- 2. profiles & stores enhancements
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS phone_key_version TEXT,
  ADD COLUMN IF NOT EXISTS phone_hash TEXT,
  ADD COLUMN IF NOT EXISTS clothing_sizes JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS no_show_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS location_consent_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_profiles_phone_hash ON public.profiles (phone_hash) WHERE phone_hash IS NOT NULL;

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS location_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS working_hours JSONB DEFAULT '{"mon":{"open":"09:00","close":"19:00"},"tue":{"open":"09:00","close":"19:00"},"wed":{"open":"09:00","close":"19:00"},"thu":{"open":"09:00","close":"19:00"},"fri":{"open":"09:00","close":"19:00"},"sat":{"open":"09:00","close":"19:00"},"sun":null}'::jsonb,
  ADD COLUMN IF NOT EXISTS delivery_mode TEXT NOT NULL DEFAULT 'both' CHECK (delivery_mode IN ('delivery', 'pickup_only', 'both')),
  ADD COLUMN IF NOT EXISTS max_delivery_km NUMERIC NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS delivery_fee_zones JSONB DEFAULT '{"0_3":10000,"3_7":15000,"7_plus":25000}'::jsonb,
  ADD COLUMN IF NOT EXISTS free_delivery_over_uzs INT,
  ADD COLUMN IF NOT EXISTS card_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS card_key_version TEXT,
  ADD COLUMN IF NOT EXISTS card_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_stores_card_hash ON public.stores (card_hash) WHERE card_hash IS NOT NULL;

-- 3. orders state machine columns
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS order_status TEXT NOT NULL DEFAULT 'awaiting_seller',
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS accept_deadline_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS fulfillment_type TEXT NOT NULL DEFAULT 'delivery' CHECK (fulfillment_type IN ('delivery', 'pickup')),
  ADD COLUMN IF NOT EXISTS pickup_code TEXT,
  ADD COLUMN IF NOT EXISTS reserved_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS picked_up_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checkout_group_id UUID,
  ADD COLUMN IF NOT EXISTS seller_payout_uzs INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS customer_pay_uzs INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS noma_subsidy_uzs INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS has_open_return BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS has_open_dispute BOOLEAN NOT NULL DEFAULT FALSE;

-- Map legacy status values to order_status safely
UPDATE public.orders
SET order_status = CASE status::text
  WHEN 'pending' THEN 'awaiting_seller'
  WHEN 'accepted' THEN 'accepted'
  WHEN 'preparing' THEN 'preparing'
  WHEN 'shipped' THEN 'out_for_delivery'
  WHEN 'delivered' THEN 'delivered'
  WHEN 'rejected' THEN 'rejected'
  WHEN 'cancelled' THEN 'cancelled'
  ELSE 'awaiting_seller'
END
WHERE order_status = 'awaiting_seller' AND status::text <> 'pending';

-- 4. Atomic variant reservation RPC
CREATE OR REPLACE FUNCTION public.reserve_variant(
  p_variant_id UUID,
  p_qty INT,
  p_order_id UUID,
  p_hold_min INT DEFAULT 120
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_stock INT;
  v_reserved INT;
  v_expires TIMESTAMPTZ;
BEGIN
  IF p_qty <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Miqdor musbat bo''lishi kerak');
  END IF;

  SELECT stock_quantity, reserved
  INTO v_stock, v_reserved
  FROM public.product_variants
  WHERE id = p_variant_id AND active = TRUE
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Mahsulot varianti topilmadi');
  END IF;

  IF (v_stock - v_reserved) < p_qty THEN
    RETURN jsonb_build_object('success', false, 'message', 'Omborda yetarli zaxira yo''q');
  END IF;

  v_expires := NOW() + make_interval(mins => p_hold_min);

  UPDATE public.product_variants
  SET reserved = reserved + p_qty
  WHERE id = p_variant_id;

  INSERT INTO public.variant_reservations (order_id, variant_id, quantity, expires_at)
  VALUES (p_order_id, p_variant_id, p_qty, v_expires);

  RETURN jsonb_build_object('success', true, 'expires_at', v_expires);
END;
$$;

CREATE OR REPLACE FUNCTION public.release_expired_reservations()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_rec RECORD;
  v_count INT := 0;
BEGIN
  FOR v_rec IN
    SELECT id, variant_id, quantity
    FROM public.variant_reservations
    WHERE released_at IS NULL AND expires_at <= NOW()
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.product_variants
    SET reserved = GREATEST(0, reserved - v_rec.quantity)
    WHERE id = v_rec.variant_id;

    UPDATE public.variant_reservations
    SET released_at = NOW()
    WHERE id = v_rec.id;

    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;

-- 5. Business minutes calculator strictly in Asia/Tashkent with 7-day loop guard
CREATE OR REPLACE FUNCTION public.add_business_minutes(
  p_store_id UUID,
  p_from_ts TIMESTAMPTZ,
  p_minutes INT
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_hours JSONB;
  v_local TIMESTAMP;
  v_day_key TEXT;
  v_day_cfg JSONB;
  v_open_t TIME;
  v_close_t TIME;
  v_day_start TIMESTAMP;
  v_day_end TIMESTAMP;
  v_remaining INT := p_minutes;
  v_avail INT;
  v_days_checked INT := 0;
  v_dow INT;
  v_keys TEXT[] := ARRAY['sun','mon','tue','wed','thu','fri','sat'];
BEGIN
  SELECT working_hours INTO v_hours FROM public.stores WHERE id = p_store_id;
  IF v_hours IS NULL THEN
    RETURN p_from_ts + make_interval(mins => p_minutes);
  END IF;

  v_local := p_from_ts AT TIME ZONE 'Asia/Tashkent';

  WHILE v_remaining > 0 LOOP
    IF v_days_checked >= 7 THEN
      RAISE EXCEPTION 'STORE_CLOSED_7_DAYS: Do''kon 7 kun ketma-ket yopiq';
    END IF;

    v_dow := EXTRACT(DOW FROM v_local)::INT;
    v_day_key := v_keys[v_dow + 1];
    v_day_cfg := v_hours -> v_day_key;

    IF v_day_cfg IS NULL OR v_day_cfg = 'null'::jsonb THEN
      v_local := date_trunc('day', v_local) + INTERVAL '1 day';
      v_days_checked := v_days_checked + 1;
      CONTINUE;
    END IF;

    v_open_t := (v_day_cfg ->> 'open')::TIME;
    v_close_t := (v_day_cfg ->> 'close')::TIME;
    v_day_start := date_trunc('day', v_local) + v_open_t;
    v_day_end := date_trunc('day', v_local) + v_close_t;

    IF v_local < v_day_start THEN
      v_local := v_day_start;
    END IF;

    IF v_local >= v_day_end THEN
      v_local := date_trunc('day', v_local) + INTERVAL '1 day';
      v_days_checked := v_days_checked + 1;
      CONTINUE;
    END IF;

    v_avail := FLOOR(EXTRACT(EPOCH FROM (v_day_end - v_local)) / 60)::INT;
    IF v_remaining <= v_avail THEN
      v_local := v_local + make_interval(mins => v_remaining);
      v_remaining := 0;
    ELSE
      v_remaining := v_remaining - v_avail;
      v_local := date_trunc('day', v_local) + INTERVAL '1 day';
      v_days_checked := v_days_checked + 1;
    END IF;
  END LOOP;

  RETURN (v_local AT TIME ZONE 'Asia/Tashkent');
END;
$$;

-- 6. Strict order & payment state machine RPCs
CREATE OR REPLACE FUNCTION public.transition_order(
  p_order_id UUID,
  p_actor_id UUID,
  p_to_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_cur TEXT;
  v_pay TEXT;
  v_allowed BOOLEAN := FALSE;
BEGIN
  SELECT order_status, payment_status INTO v_cur, v_pay
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Buyurtma topilmadi');
  END IF;

  v_allowed := CASE v_cur
    WHEN 'created' THEN p_to_status IN ('awaiting_seller', 'cancelled')
    WHEN 'awaiting_seller' THEN p_to_status IN ('accepted', 'rejected', 'expired', 'cancelled')
    WHEN 'accepted' THEN p_to_status IN ('preparing', 'cancelled')
    WHEN 'preparing' THEN p_to_status IN ('out_for_delivery', 'ready_for_pickup', 'cancelled')
    WHEN 'out_for_delivery' THEN p_to_status IN ('delivered')
    WHEN 'ready_for_pickup' THEN p_to_status IN ('picked_up', 'expired')
    WHEN 'delivered' THEN p_to_status IN ('completed')
    WHEN 'picked_up' THEN p_to_status IN ('completed')
    ELSE FALSE
  END;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object('success', false, 'message', format('Holat o''tishi ruxsat etilmagan: %s -> %s', v_cur, p_to_status));
  END IF;

  IF p_to_status IN ('delivered', 'picked_up') AND v_pay NOT IN ('paid_to_seller', 'pay_on_delivery', 'pay_at_store') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Topshirishdan oldin to''lov holati tasdiqlangan bo''lishi kerak');
  END IF;

  UPDATE public.orders
  SET order_status = p_to_status,
      delivered_at = CASE WHEN p_to_status = 'delivered' THEN NOW() ELSE delivered_at END,
      picked_up_at = CASE WHEN p_to_status = 'picked_up' THEN NOW() ELSE picked_up_at END,
      updated_at = NOW()
  WHERE id = p_order_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (p_actor_id, 'order_status_transition', 'order', p_order_id::text, jsonb_build_object('from', v_cur, 'to', p_to_status));

  RETURN jsonb_build_object('success', true, 'from', v_cur, 'to', p_to_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_payment(
  p_order_id UUID,
  p_actor_id UUID,
  p_to_payment_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_cur TEXT;
  v_allowed BOOLEAN := FALSE;
BEGIN
  SELECT payment_status INTO v_cur
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Buyurtma topilmadi');
  END IF;

  v_allowed := CASE v_cur
    WHEN 'unpaid' THEN p_to_payment_status IN ('awaiting_confirmation', 'pay_on_delivery', 'pay_at_store', 'paid_to_seller')
    WHEN 'awaiting_confirmation' THEN p_to_payment_status IN ('paid_to_seller', 'disputed', 'unpaid')
    WHEN 'pay_on_delivery' THEN p_to_payment_status IN ('paid_to_seller', 'disputed')
    WHEN 'pay_at_store' THEN p_to_payment_status IN ('paid_to_seller', 'disputed')
    WHEN 'paid_to_seller' THEN p_to_payment_status IN ('disputed', 'refunded')
    WHEN 'disputed' THEN p_to_payment_status IN ('paid_to_seller', 'refunded')
    ELSE FALSE
  END;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object('success', false, 'message', format('To''lov holati o''tishi ruxsat etilmagan: %s -> %s', v_cur, p_to_payment_status));
  END IF;

  UPDATE public.orders
  SET payment_status = p_to_payment_status,
      updated_at = NOW()
  WHERE id = p_order_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (p_actor_id, 'payment_status_transition', 'order', p_order_id::text, jsonb_build_object('from', v_cur, 'to', p_to_payment_status));

  RETURN jsonb_build_object('success', true, 'from', v_cur, 'to', p_to_payment_status);
END;
$$;
