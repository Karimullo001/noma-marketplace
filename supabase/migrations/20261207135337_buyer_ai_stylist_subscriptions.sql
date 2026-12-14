-- Web AI entitlements use the Supabase profile UUID. Existing Telegram balances remain intact.
ALTER TABLE public.look_usage ADD COLUMN monthly_period_end timestamptz;
ALTER TABLE public.payment_requests ADD COLUMN buyer_user_id uuid REFERENCES public.profiles(id);
CREATE INDEX payment_requests_buyer_created ON public.payment_requests (buyer_user_id, created_at DESC);
CREATE UNIQUE INDEX payment_receipts_web_digest ON public.payment_receipts (sha256)
  WHERE storage_path LIKE 'ai/%' AND sha256 IS NOT NULL;
CREATE INDEX specialist_coupons_buyer_active ON public.specialist_coupons (telegram_id, expires_at)
  WHERE status = 'active';

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('ai-payment-receipts', 'ai-payment-receipts', false, 4194304,
  ARRAY['application/pdf', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;

CREATE FUNCTION public.get_ai_stylist_usage(p_user_id uuid)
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
    'specialistDiscountAvailable', EXISTS (
      SELECT 1 FROM public.specialist_coupons WHERE telegram_id = p_user_id::text
        AND status = 'active' AND used_order_id IS NULL AND expires_at > now()
    ));
END;
$$;

CREATE FUNCTION public.reserve_ai_stylist_look(p_user_id uuid, p_has_image boolean, p_basic_model text, p_pro_model text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_usage jsonb;
  v_result jsonb;
  v_reset timestamptz;
  v_plan text;
  v_model text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('ai-look:' || p_user_id::text, 0));
  v_usage := public.get_ai_stylist_usage(p_user_id);
  v_plan := v_usage->>'plan';
  IF p_has_image AND v_plan NOT IN ('pro', 'specialist') THEN
    RETURN jsonb_build_object('success', false, 'reason', 'image_requires_pro');
  END IF;
  v_model := CASE WHEN v_plan IN ('pro', 'specialist') THEN p_pro_model ELSE p_basic_model END;
  INSERT INTO public.ai_look_balances (telegram_id, trial_remaining)
  VALUES (p_user_id::text, (v_usage->>'remainingTrials')::int)
  ON CONFLICT (telegram_id) DO NOTHING;

  v_reset := (v_usage->>'quotaResetsAt')::timestamptz;
  IF v_reset IS NOT NULL THEN
    UPDATE public.ai_look_balances SET monthly_used = 0, monthly_period_end = v_reset
    WHERE telegram_id = p_user_id::text AND monthly_period_end IS DISTINCT FROM v_reset;
  END IF;

  v_result := public.consume_look(p_user_id::text, v_plan, (v_usage->>'monthlyLimit')::int,
    (v_usage->>'dailyCap')::int, v_model);
  IF v_result->>'balance_type' = 'monthly' THEN
    UPDATE public.look_usage SET monthly_period_end = v_reset WHERE id = (v_result->>'usage_id')::uuid;
  END IF;
  RETURN v_result || jsonb_build_object('plan', v_plan, 'model', v_model);
END;
$$;

CREATE OR REPLACE FUNCTION public.refund_look(p_usage_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_usage public.look_usage%ROWTYPE;
BEGIN
  SELECT * INTO v_usage FROM public.look_usage WHERE id = p_usage_id AND NOT refunded FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  IF v_usage.balance_type = 'trial' THEN
    UPDATE public.ai_look_balances SET trial_remaining = trial_remaining + 1 WHERE telegram_id = v_usage.telegram_id;
  ELSIF v_usage.balance_type = 'monthly' THEN
    UPDATE public.ai_look_balances SET
      monthly_used = greatest(0, monthly_used - 1),
      daily_used = CASE WHEN daily_date = (v_usage.created_at AT TIME ZONE 'Asia/Tashkent')::date
        THEN greatest(0, daily_used - 1) ELSE daily_used END
    WHERE telegram_id = v_usage.telegram_id AND monthly_period_end IS NOT DISTINCT FROM v_usage.monthly_period_end;
  ELSIF v_usage.balance_type = 'pack' THEN
    UPDATE public.ai_look_balances SET pack_remaining = pack_remaining + 1 WHERE telegram_id = v_usage.telegram_id;
  END IF;

  UPDATE public.look_usage SET refunded = true, is_fallback = true WHERE id = p_usage_id;
  RETURN true;
END;
$$;

CREATE FUNCTION public.create_ai_stylist_payment(p_user_id uuid, p_plan text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_request public.payment_requests%ROWTYPE;
  v_amount int;
  v_kind text;
BEGIN
  v_amount := CASE p_plan WHEN 'standard' THEN 29000 WHEN 'pro' THEN 79000 WHEN 'specialist' THEN 160000
    WHEN 'pack_20' THEN 15000 WHEN 'pack_50' THEN 33000 END;
  IF v_amount IS NULL THEN RETURN NULL; END IF;
  v_kind := CASE WHEN p_plan IN ('pack_20','pack_50') THEN 'look_pack' ELSE 'ai_plan' END;
  PERFORM pg_advisory_xact_lock(hashtextextended('ai-payment:' || p_user_id::text || ':' || p_plan, 0));
  SELECT * INTO v_request FROM public.payment_requests
  WHERE buyer_user_id = p_user_id AND plan = p_plan
    AND (status IN ('submitted', 'late_submitted') OR (status = 'pending' AND expires_at > now()))
  ORDER BY created_at DESC LIMIT 1;

  IF NOT FOUND THEN
    LOOP
      INSERT INTO public.payment_requests (token, telegram_id, buyer_user_id, kind, plan, amount_uzs, reference_code, expires_at)
      VALUES (replace(gen_random_uuid()::text, '-', ''), p_user_id::text, p_user_id, v_kind, p_plan, v_amount,
        'NM-' || translate(upper(left(gen_random_uuid()::text, 5)), '01', 'GH'), now() + interval '24 hours')
      ON CONFLICT DO NOTHING RETURNING * INTO v_request;
      IF FOUND THEN EXIT; END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('id', v_request.id, 'plan', v_request.plan, 'amount_uzs', v_request.amount_uzs,
    'reference_code', v_request.reference_code, 'status', v_request.status, 'expires_at', v_request.expires_at);
END;
$$;

CREATE FUNCTION public.submit_ai_stylist_receipt(p_user_id uuid, p_request_id uuid, p_path text, p_digest text)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_request public.payment_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_request FROM public.payment_requests
    WHERE id = p_request_id AND buyer_user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF EXISTS (SELECT 1 FROM public.payment_receipts WHERE request_id = p_request_id AND sha256 = p_digest) THEN
    RETURN 'submitted';
  END IF;
  IF v_request.status <> 'pending' OR v_request.expires_at <= now() THEN RETURN 'closed'; END IF;
  INSERT INTO public.payment_receipts (request_id, telegram_file_id, sha256, storage_path)
    VALUES (p_request_id, 'web', p_digest, p_path) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 'duplicate'; END IF;
  UPDATE public.payment_requests SET status = 'submitted', updated_at = now() WHERE id = p_request_id;
  INSERT INTO public.payment_events (request_id, actor, event_type)
    VALUES (p_request_id, p_user_id::text, 'receipt_submitted');
  RETURN 'submitted';
END;
$$;

CREATE FUNCTION public.approve_ai_stylist_payment(p_request_id uuid, p_admin_id text, p_received_uzs int)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_request public.payment_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_request FROM public.payment_requests WHERE id = p_request_id AND buyer_user_id IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'reason', 'not_found'); END IF;
  IF v_request.amount_uzs IS DISTINCT FROM p_received_uzs THEN
    RETURN jsonb_build_object('success', false, 'reason', 'wrong_amount');
  END IF;
  RETURN public.approve_payment_request(p_request_id, p_admin_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_payment_request(
  p_request_id UUID,
  p_admin_tg_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_req RECORD;
  v_owner_type TEXT;
  v_owner_id TEXT;
  v_sub RECORD;
  v_now TIMESTAMPTZ := NOW();
  v_period_start TIMESTAMPTZ;
  v_period_end TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_req
  FROM public.payment_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Ariza topilmadi');
  END IF;

  IF v_req.status NOT IN ('submitted', 'late_submitted') THEN
    RETURN jsonb_build_object('success', false, 'already_decided', true, 'decided_by', v_req.decided_by, 'decided_at', v_req.decided_at);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.payment_receipts WHERE request_id = p_request_id) THEN
    RETURN jsonb_build_object('success', false, 'reason', 'missing_receipt');
  END IF;

  IF v_req.buyer_user_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('ai-look:' || v_req.buyer_user_id::text, 0));
  END IF;

  UPDATE public.payment_requests
  SET status = 'approved',
      decided_by = p_admin_tg_id,
      decided_at = v_now,
      amount_confirmed_total = v_req.amount_uzs,
      updated_at = v_now
  WHERE id = p_request_id;

  INSERT INTO public.payments (request_id, amount_uzs, method, type, confirmed_by, confirmed_at, idempotency_key)
  VALUES (p_request_id, v_req.amount_uzs, 'manual', 'payment', p_admin_tg_id, v_now, 'req:' || p_request_id::text)
  ON CONFLICT (idempotency_key) DO NOTHING;

  IF v_req.kind IN ('ai_plan', 'seller_plan') THEN
    v_owner_type := CASE WHEN v_req.kind = 'seller_plan' THEN 'store' ELSE 'user' END;
    v_owner_id := CASE WHEN v_req.kind = 'seller_plan' THEN COALESCE(v_req.store_id::text, v_req.telegram_id) ELSE v_req.telegram_id END;

    SELECT * INTO v_sub
    FROM public.subscriptions
    WHERE owner_type = v_owner_type AND owner_id = v_owner_id AND kind = v_req.kind
    FOR UPDATE;

    IF FOUND AND v_sub.status = 'active' AND v_sub.period_end > v_now AND v_sub.plan = v_req.plan THEN
      v_period_start := v_sub.period_start;
      v_period_end := v_sub.period_end + INTERVAL '30 days';
    ELSE
      v_period_start := v_now;
      v_period_end := v_now + INTERVAL '30 days';
    END IF;

    INSERT INTO public.subscriptions (owner_type, owner_id, kind, plan, status, period_start, period_end, grace_until, updated_at)
    VALUES (v_owner_type, v_owner_id, v_req.kind, v_req.plan, 'active', v_period_start, v_period_end, NULL, v_now)
    ON CONFLICT (owner_type, owner_id, kind) DO UPDATE
    SET plan = EXCLUDED.plan,
        status = 'active',
        period_start = EXCLUDED.period_start,
        period_end = EXCLUDED.period_end,
        grace_until = NULL,
        pending_plan = NULL,
        updated_at = v_now;
  END IF;

  IF v_req.kind = 'look_pack' AND v_req.plan IN ('pack_20', 'pack_50') THEN
    INSERT INTO public.ai_look_balances (telegram_id, pack_remaining, trial_remaining)
      VALUES (v_req.telegram_id, CASE WHEN v_req.plan = 'pack_20' THEN 20 ELSE 50 END,
        CASE WHEN v_req.buyer_user_id IS NULL THEN 3 ELSE
          (public.get_ai_stylist_usage(v_req.buyer_user_id)->>'remainingTrials')::int END)
    ON CONFLICT (telegram_id) DO UPDATE SET
      pack_remaining = CASE WHEN ai_look_balances.pack_expires_at <= v_now THEN 0
        ELSE ai_look_balances.pack_remaining END + EXCLUDED.pack_remaining,
      pack_expires_at = NULL, updated_at = v_now;
  ELSIF v_req.kind = 'ai_plan' AND v_req.plan = 'specialist' THEN
    INSERT INTO public.specialist_coupons (telegram_id, discount_pct, expires_at)
      VALUES (v_req.telegram_id, 15, v_period_end);
  END IF;

  INSERT INTO public.payment_events (request_id, actor, event_type, details)
  VALUES (p_request_id, p_admin_tg_id, 'approved', jsonb_build_object('plan', v_req.plan, 'amount_uzs', v_req.amount_uzs));

  IF v_req.telegram_id ~ '^[0-9]+$' THEN
    INSERT INTO public.notifications_outbox (bot_type, chat_id, payload, dedupe_key)
  VALUES (
    'payment',
    v_req.telegram_id,
    jsonb_build_object(
      'text',
      format('✅ <b>To''lov tasdiqlandi!</b>\nTarif: <b>%s</b>\nFaol: <b>%s</b> gacha', v_req.plan, to_char(COALESCE(v_period_end, v_now + INTERVAL '30 days') AT TIME ZONE 'Asia/Tashkent', 'YYYY-MM-DD HH24:MI'))
    ),
    'pay_approved:' || p_request_id::text
  )
  ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;

  END IF;

  RETURN jsonb_build_object('success', true, 'period_end', v_period_end);
END;
$$;

-- Preserve checkout idempotency and put the coupon in the same transaction as orders and stock.
ALTER FUNCTION public.checkout_marketplace_order(uuid,text,text,text,text,text,text,text,numeric,numeric,text)
  RENAME TO checkout_marketplace_order_before_ai_coupon;
REVOKE ALL ON FUNCTION public.checkout_marketplace_order_before_ai_coupon(uuid,text,text,text,text,text,text,text,numeric,numeric,text)
  FROM public, anon, authenticated, service_role;

CREATE FUNCTION public.checkout_marketplace_order(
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
  v_checkout := public.checkout_marketplace_order_before_ai_coupon(p_customer_id, p_customer_name,
    p_customer_phone, p_delivery_city, p_delivery_address, p_delivery_notes, p_payment_method,
    p_fulfillment_type, p_latitude, p_longitude, p_idempotency_key);
  IF v_checkout #>> '{result,success}' IS DISTINCT FROM 'true' OR v_checkout->>'replayed' = 'true' THEN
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
    v_discount := round(v_subtotal * 0.15, 2);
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

REVOKE EXECUTE ON FUNCTION public.get_ai_stylist_usage(uuid),
  public.reserve_ai_stylist_look(uuid,boolean,text,text), public.refund_look(uuid),
  public.create_ai_stylist_payment(uuid,text), public.submit_ai_stylist_receipt(uuid,uuid,text,text),
  public.approve_ai_stylist_payment(uuid,text,int), public.approve_payment_request(uuid,text),
  public.checkout_marketplace_order(uuid,text,text,text,text,text,text,text,numeric,numeric,text)
  FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ai_stylist_usage(uuid),
  public.reserve_ai_stylist_look(uuid,boolean,text,text), public.refund_look(uuid),
  public.create_ai_stylist_payment(uuid,text), public.submit_ai_stylist_receipt(uuid,uuid,text,text),
  public.approve_ai_stylist_payment(uuid,text,int), public.approve_payment_request(uuid,text),
  public.checkout_marketplace_order(uuid,text,text,text,text,text,text,text,numeric,numeric,text)
  TO service_role;
-- Clients must not call the existing generic reservation RPC directly with their own limits.
REVOKE EXECUTE ON FUNCTION public.consume_look(text,text,int,int,text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_look(text,text,int,int,text) TO service_role;

CREATE FUNCTION public.reject_ai_stylist_payment(p_request_id uuid, p_admin_id text, p_reason text)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.payment_requests SET status = 'rejected', decided_by = p_admin_id,
    decided_at = now(), updated_at = now(), reject_reason = p_reason
  WHERE id = p_request_id AND buyer_user_id IS NOT NULL AND status = 'submitted';
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.payment_events (request_id, actor, event_type, details)
    VALUES (p_request_id, p_admin_id, 'rejected', jsonb_build_object('reason',p_reason));
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reject_ai_stylist_payment(uuid,text,text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_ai_stylist_payment(uuid,text,text) TO service_role;

CREATE FUNCTION public.release_specialist_coupon_on_cancel()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.specialist_coupons
  SET status = CASE WHEN expires_at > now() THEN 'active' ELSE 'expired' END, used_order_id = NULL
  WHERE used_order_id = NEW.id AND status = 'used';
  RETURN NEW;
END;
$$;
CREATE TRIGGER release_specialist_coupon_on_cancel
AFTER UPDATE OF status ON public.orders
FOR EACH ROW WHEN (
  NEW.status IN ('cancelled','rejected') AND OLD.status IS DISTINCT FROM NEW.status
)
EXECUTE FUNCTION public.release_specialist_coupon_on_cancel();
REVOKE EXECUTE ON FUNCTION public.release_specialist_coupon_on_cancel() FROM public, anon, authenticated;
