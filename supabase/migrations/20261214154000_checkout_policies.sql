-- Enforce the store policy inside the checkout transaction, after the store lock.
CREATE FUNCTION public.check_fulfillment_mode() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.payment_method='card_on_delivery' AND EXISTS(SELECT FROM public.stores WHERE id=NEW.store_id AND seller_id=NEW.customer_id) THEN
    RAISE EXCEPTION 'O‘z do‘koningizdan karta orqali xarid qilib bo‘lmaydi.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.stores WHERE id=NEW.store_id AND (
      (delivery_mode='pickup_only' AND NEW.fulfillment_type='delivery') OR
      (delivery_mode='delivery' AND NEW.fulfillment_type='pickup'))) THEN
    RAISE EXCEPTION USING ERRCODE='P1001', MESSAGE='Do‘kon bu yetkazish usulini taklif qilmaydi.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER order_fulfillment_mode BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.check_fulfillment_mode();

-- Use the same database flag for the offer, checkout quote and final charge.
-- Previously issued coupons stay unused when subsidies are disabled.
CREATE OR REPLACE FUNCTION public.get_ai_stylist_usage(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_balance public.ai_look_balances%ROWTYPE;
  v_subscription public.subscriptions%ROWTYPE;
  v_plan text := 'free';
  v_monthly_limit int;
  v_daily_cap int;
  v_reset timestamptz;
  v_trial int;
  v_pack int;
BEGIN
  SELECT * INTO v_subscription FROM public.subscriptions
  WHERE owner_type = 'user' AND owner_id = p_user_id::text AND kind = 'ai_plan'
    AND status = 'active' AND period_end > now()
    AND plan IN ('standard', 'pro', 'specialist');
  IF FOUND THEN
    v_plan := v_subscription.plan;
    -- Renewing early extends access without immediately refilling the current 30-day quota.
    v_reset := least(v_subscription.period_end,
      v_subscription.period_start + interval '30 days' *
      (1 + floor(extract(epoch FROM (now() - v_subscription.period_start)) / 2592000)));
  END IF;
  v_monthly_limit := CASE v_plan WHEN 'standard' THEN 60 WHEN 'pro' THEN 200 WHEN 'specialist' THEN 300 ELSE 0 END;
  v_daily_cap := CASE v_plan WHEN 'standard' THEN 10 WHEN 'pro' THEN 30 WHEN 'specialist' THEN 50 ELSE 0 END;

  SELECT * INTO v_balance FROM public.ai_look_balances WHERE telegram_id = p_user_id::text;
  IF FOUND THEN
    v_trial := least(3, v_balance.trial_remaining);
  ELSE
    SELECT greatest(0, 3 - count(*)::int) INTO v_trial
    FROM public.audit_logs WHERE actor_id = p_user_id AND action = 'ai_look_generated'
      AND details->>'tracker_id' = 'user:' || p_user_id::text;
  END IF;
  v_pack := CASE WHEN v_balance.pack_expires_at IS NULL OR v_balance.pack_expires_at > now()
    THEN coalesce(v_balance.pack_remaining, 0) ELSE 0 END;

  RETURN jsonb_build_object('plan', v_plan, 'remainingTrials', v_trial, 'monthlyLimit', v_monthly_limit,
    'dailyCap', v_daily_cap, 'packRemaining', v_pack, 'periodEnd', v_subscription.period_end,
    'quotaResetsAt', v_reset, 'monthlyRemaining', greatest(0, v_monthly_limit -
      CASE WHEN v_balance.monthly_period_end = v_reset THEN v_balance.monthly_used ELSE 0 END),
    'subsidyEnabled', EXISTS (SELECT 1 FROM public.feature_flags WHERE key='subsidy_enabled' AND enabled),
    'specialistDiscountAvailable', EXISTS (SELECT 1 FROM public.feature_flags WHERE key='subsidy_enabled' AND enabled) AND EXISTS (
      SELECT 1 FROM public.specialist_coupons WHERE telegram_id = p_user_id::text
        AND status = 'active' AND used_order_id IS NULL AND expires_at > now()
    ));
END;
$$;

CREATE OR REPLACE FUNCTION public.checkout_marketplace_order(
  p_customer_id uuid, p_customer_name text, p_customer_phone text,
  p_delivery_city text, p_delivery_address text, p_delivery_notes text,
  p_payment_method text, p_fulfillment_type text, p_latitude numeric,
  p_longitude numeric, p_idempotency_key text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_checkout jsonb;
  v_coupon uuid;
  v_order_id uuid;
  v_position int;
  v_discount numeric;
  v_subtotal numeric;
BEGIN
  IF p_fulfillment_type='delivery' AND p_payment_method<>'card_on_delivery' THEN
    RETURN jsonb_build_object('result',jsonb_build_object('success',false,'message','Taksi uchun karta orqali to‘lang.'));
  END IF;
  v_checkout := public.checkout_marketplace_order_before_ai_coupon(p_customer_id, p_customer_name,
    p_customer_phone, p_delivery_city, p_delivery_address, p_delivery_notes, p_payment_method,
    p_fulfillment_type, p_latitude, p_longitude, p_idempotency_key);
  IF v_checkout #>> '{result,success}' IS DISTINCT FROM 'true' OR v_checkout->>'replayed' = 'true' THEN
    RETURN v_checkout;
  END IF;

  UPDATE public.orders SET offer_accepted_at=now(), offer_version='2026-12-14', requires_pickup_code=fulfillment_type='pickup'
    WHERE id IN (SELECT (value->>'id')::uuid FROM jsonb_array_elements(v_checkout #> '{result,orders}'));
  IF NOT EXISTS (SELECT 1 FROM public.feature_flags WHERE key='subsidy_enabled' AND enabled) THEN
    RETURN v_checkout;
  END IF;
  SELECT id INTO v_coupon FROM public.specialist_coupons
  WHERE telegram_id = p_customer_id::text AND status = 'active' AND used_order_id IS NULL AND expires_at > now()
  ORDER BY expires_at, id LIMIT 1 FOR UPDATE;

  IF v_coupon IS NOT NULL THEN
    SELECT (value->>'id')::uuid, (value->>'subtotal')::numeric, (ordinality - 1)::int
    INTO v_order_id, v_subtotal, v_position
    FROM jsonb_array_elements(v_checkout #> '{result,orders}') WITH ORDINALITY
    ORDER BY (value->>'subtotal')::numeric DESC, ordinality LIMIT 1;
    v_discount := CASE WHEN v_subtotal >= 150000 THEN least(40000, floor(v_subtotal * 0.15 / 100) * 100) ELSE 0 END;
    IF v_discount > 0 THEN
      UPDATE public.orders SET total_amount = total_amount - v_discount WHERE id = v_order_id;
      UPDATE public.payment_records SET amount = amount - v_discount WHERE order_id = v_order_id AND status = 'unpaid';
      UPDATE public.specialist_coupons SET status = 'used', used_order_id = v_order_id WHERE id = v_coupon;
      v_checkout := jsonb_set(v_checkout, ARRAY['result','orders',v_position::text,'specialist_discount'], to_jsonb(v_discount));
      v_checkout := jsonb_set(v_checkout, ARRAY['result','orders',v_position::text,'total_amount'], to_jsonb(v_subtotal - v_discount));
      IF p_idempotency_key IS NOT NULL THEN
        UPDATE public.app_settings SET value = jsonb_set(value,'{result}',v_checkout->'result')
        WHERE key = 'checkout:' || p_customer_id::text || ':' || p_idempotency_key;
      END IF;
    END IF;
  END IF;
  RETURN v_checkout;
END;
$$;
