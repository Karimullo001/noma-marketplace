-- Preserve map pins when upgrading databases installed only from repository migrations.
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS latitude NUMERIC,
  ADD COLUMN IF NOT EXISTS longitude NUMERIC;
ALTER TABLE public.addresses
  ADD COLUMN IF NOT EXISTS latitude NUMERIC,
  ADD COLUMN IF NOT EXISTS longitude NUMERIC;

-- These columns are timestamptz. Converting to a local wall clock before insertion
-- delays due notifications by five hours when the database session runs in UTC.
ALTER TABLE public.notifications_outbox ALTER COLUMN next_attempt_at SET DEFAULT now();

-- Store the checkout result in the same transaction as the order and stock changes.
CREATE FUNCTION public.checkout_marketplace_order(
  p_customer_id UUID, p_customer_name TEXT, p_customer_phone TEXT,
  p_delivery_city TEXT, p_delivery_address TEXT, p_delivery_notes TEXT,
  p_payment_method TEXT, p_fulfillment_type TEXT, p_latitude NUMERIC,
  p_longitude NUMERIC, p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_cart_id UUID;
  v_key TEXT;
  v_cached JSONB;
  v_result JSONB;
  v_request_hash TEXT;
  v_address_id UUID;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    v_key := 'checkout:' || p_customer_id::text || ':' || p_idempotency_key;
    v_request_hash := encode(sha256(convert_to(jsonb_build_array(
      p_customer_name, p_customer_phone, p_delivery_city, p_delivery_address,
      p_delivery_notes, p_payment_method, p_fulfillment_type, p_latitude, p_longitude
    )::text, 'UTF8')), 'hex');
    PERFORM pg_advisory_xact_lock(hashtextextended(v_key, 0));

    SELECT value INTO v_cached FROM public.app_settings WHERE key = v_key;
    IF FOUND THEN
      IF v_cached ? 'request_hash' AND v_cached->>'request_hash' <> v_request_hash THEN
        RETURN jsonb_build_object('conflict', true);
      END IF;
      RETURN jsonb_build_object('replayed', true, 'legacy', NOT (v_cached ? 'result'), 'result', COALESCE(v_cached->'result', v_cached));
    END IF;
  END IF;

  SELECT id INTO v_cart_id FROM public.carts WHERE user_id = p_customer_id FOR UPDATE;

  -- Recheck availability and card eligibility from the same locked cart used by checkout_cart.
  PERFORM 1
  FROM public.cart_items ci
  JOIN public.product_variants pv ON pv.id = ci.variant_id
  JOIN public.products p ON p.id = ci.product_id
  JOIN public.stores s ON s.id = p.store_id
  WHERE ci.cart_id = v_cart_id
  ORDER BY pv.id
  FOR UPDATE OF ci, pv, p, s;

  IF EXISTS (
    SELECT 1 FROM public.cart_items ci
    JOIN public.product_variants pv ON pv.id = ci.variant_id
    JOIN public.products p ON p.id = ci.product_id
    WHERE ci.cart_id = v_cart_id AND (
      pv.product_id <> p.id OR NOT pv.active OR p.moderation_status <> 'approved' OR p.hidden_due_to_reports
    )
  ) THEN
    RETURN jsonb_build_object('result', jsonb_build_object(
      'success', false, 'message', 'Savatdagi mahsulotlardan biri hozir xarid uchun mavjud emas.'
    ));
  END IF;

  IF p_payment_method = 'card_on_delivery' AND EXISTS (
    SELECT 1 FROM public.cart_items ci
    JOIN public.products p ON p.id = ci.product_id
    JOIN public.stores s ON s.id = p.store_id
    WHERE ci.cart_id = v_cart_id AND (coalesce(s.card_encrypted, '') = '' OR coalesce(s.card_key_version, '') = '')
  ) THEN
    RETURN jsonb_build_object('result', jsonb_build_object(
      'success', false, 'message', 'Savatdagi barcha do''konlar karta o''tkazmasini qabul qila olmaydi. Naqd pul usulini tanlang.'
    ));
  END IF;

  v_result := public.checkout_cart(
    p_customer_id, p_customer_name, p_customer_phone, p_delivery_city, p_delivery_address,
    p_delivery_notes, p_payment_method, p_fulfillment_type, p_latitude, p_longitude
  );
  IF v_result->>'success' = 'true' AND p_fulfillment_type = 'delivery' THEN
    SELECT id INTO v_address_id FROM public.addresses
    WHERE user_id = p_customer_id AND latitude = p_latitude AND longitude = p_longitude
    ORDER BY is_default DESC, updated_at DESC, id LIMIT 1;
    UPDATE public.addresses SET is_default = false
    WHERE user_id = p_customer_id AND is_default AND id IS DISTINCT FROM v_address_id;
    IF v_address_id IS NULL THEN
      INSERT INTO public.addresses (user_id, label, city, street_address, phone, latitude, longitude, is_default)
      VALUES (p_customer_id, 'Yetkazib berish', p_delivery_city, p_delivery_address,
        p_customer_phone, p_latitude, p_longitude, true);
    ELSE
      UPDATE public.addresses SET label = 'Yetkazib berish', city = p_delivery_city,
        street_address = p_delivery_address, phone = p_customer_phone, is_default = true
      WHERE id = v_address_id;
    END IF;
  END IF;

  IF v_key IS NOT NULL AND v_result->>'success' = 'true' THEN
    INSERT INTO public.app_settings (key, value)
    VALUES (v_key, jsonb_build_object('request_hash', v_request_hash, 'result', v_result));
  END IF;
  RETURN jsonb_build_object('replayed', false, 'result', v_result);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.checkout_marketplace_order(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_marketplace_order(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, TEXT
) TO service_role;

-- Immediate dispatch and cron compete for the same lease.
CREATE FUNCTION public.claim_outbox_item(p_id UUID)
RETURNS SETOF public.notifications_outbox
LANGUAGE sql
SET search_path = pg_catalog, public, pg_temp
AS $$
  UPDATE public.notifications_outbox
  SET status = 'processing', attempts = attempts + 1,
      locked_until = now() + interval '60 seconds', updated_at = now()
  WHERE id = p_id AND status IN ('pending', 'failed')
    AND attempts < max_attempts AND next_attempt_at <= now() AND deliver_after <= now()
    AND (locked_until IS NULL OR locked_until < now())
  RETURNING *;
$$;
REVOKE EXECUTE ON FUNCTION public.claim_outbox_item(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_outbox_item(UUID) TO service_role;

ALTER TABLE public.payment_receipts ADD COLUMN telegram_file_unique_id TEXT;
CREATE UNIQUE INDEX payment_receipts_telegram_file_unique
  ON public.payment_receipts (telegram_file_unique_id);

-- Bind a check to its owner and request. Persist the review and acknowledgement together.
CREATE FUNCTION public.submit_payment_receipt(
  p_telegram_id TEXT, p_reference_code TEXT, p_file_id TEXT,
  p_file_unique_id TEXT, p_file_type TEXT, p_admin_chat_ids TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_request public.payment_requests%ROWTYPE;
  v_receipt_id UUID;
  v_status TEXT;
BEGIN
  IF p_file_type NOT IN ('photo', 'document') OR nullif(p_file_id, '') IS NULL
     OR nullif(p_file_unique_id, '') IS NULL OR coalesce(cardinality(p_admin_chat_ids), 0) = 0 THEN
    RAISE EXCEPTION 'Invalid payment receipt';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('receipt:' || p_telegram_id, 0));
  IF p_reference_code IS NULL AND (
    SELECT count(*) FROM public.payment_requests
    WHERE telegram_id = p_telegram_id AND status IN ('pending', 'expired')
  ) > 1 THEN
    RETURN jsonb_build_object('status', 'reference_required');
  END IF;

  SELECT * INTO v_request FROM public.payment_requests
  WHERE telegram_id = p_telegram_id
    AND status IN ('pending', 'expired')
    AND (p_reference_code IS NULL OR reference_code = p_reference_code)
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.payment_receipts r
               JOIN public.payment_requests p ON p.id = r.request_id
               WHERE r.telegram_file_unique_id = p_file_unique_id AND p.telegram_id = p_telegram_id) THEN
      RETURN jsonb_build_object('status', 'already_submitted');
    END IF;
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  INSERT INTO public.payment_receipts (request_id, telegram_file_id, telegram_file_unique_id)
  VALUES (v_request.id, p_file_id, p_file_unique_id)
  ON CONFLICT (telegram_file_unique_id) DO NOTHING
  RETURNING id INTO v_receipt_id;
  IF v_receipt_id IS NULL THEN
    RETURN jsonb_build_object('status', 'duplicate_file');
  END IF;

  v_status := CASE WHEN v_request.expires_at <= now() OR v_request.status = 'expired'
               THEN 'late_submitted' ELSE 'submitted' END;
  UPDATE public.payment_requests
  SET status = v_status, attempts = attempts + 1, updated_at = now()
  WHERE id = v_request.id;

  INSERT INTO public.payment_events (request_id, actor, event_type, details)
  VALUES (v_request.id, p_telegram_id, v_status, jsonb_build_object('receipt_id', v_receipt_id));

  INSERT INTO public.notifications_outbox (bot_type, chat_id, payload, dedupe_key)
  SELECT 'payment', recipient, jsonb_build_object(
    'text', format(E'Yangi to\x27lov cheki\nKod: %s\nSumma: %s UZS',
      regexp_replace(v_request.reference_code, '[^A-Za-z0-9-]', '', 'g'), v_request.amount_uzs),
    'media', jsonb_build_object('type', p_file_type, 'file_id', p_file_id),
    'reply_markup', jsonb_build_object('inline_keyboard', jsonb_build_array(jsonb_build_array(
      jsonb_build_object('text', 'Tasdiqlash', 'callback_data', 'pay_approve:' || v_request.id::text)
    )))
  ), 'pay_receipt:' || v_request.id::text || ':' || recipient
  FROM (SELECT DISTINCT unnest(p_admin_chat_ids) AS recipient) recipients;

  INSERT INTO public.notifications_outbox (bot_type, chat_id, payload, dedupe_key)
  VALUES ('payment', p_telegram_id,
    jsonb_build_object('text', 'Chek qabul qilindi va tekshiruvga yuborildi.'),
    'pay_receipt_received:' || v_request.id::text);

  RETURN jsonb_build_object('status', v_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.submit_payment_receipt(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_payment_receipt(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[])
  TO service_role;

-- Keep the existing state machine and make identical requests no-ops under its order lock.
ALTER FUNCTION public.transition_order_status(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT)
  RENAME TO apply_order_status_transition;

CREATE FUNCTION public.transition_order_status(
  p_order_id UUID, p_actor_id UUID, p_new_status TEXT,
  p_delivery_fee NUMERIC DEFAULT NULL, p_estimated_time TEXT DEFAULT NULL,
  p_delivery_method TEXT DEFAULT NULL, p_courier_contact TEXT DEFAULT NULL,
  p_tracking_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_delivery public.deliveries%ROWTYPE;
  v_result JSONB;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Buyurtma topilmadi.');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles a JOIN public.stores s ON s.id = v_order.store_id
    WHERE a.id = p_actor_id AND NOT a.is_suspended
      AND (a.role = 'admin' OR a.id IN (s.seller_id, v_order.customer_id))
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Ushbu holatga o''tishga ruxsat yo''q.');
  END IF;

  IF v_order.status = p_new_status THEN
    SELECT * INTO v_delivery FROM public.deliveries WHERE order_id = p_order_id;
    IF (p_delivery_fee IS NULL OR p_delivery_fee = v_order.delivery_fee)
       AND (p_estimated_time IS NULL OR p_estimated_time IS NOT DISTINCT FROM v_delivery.estimated_time)
       AND (p_delivery_method IS NULL OR p_delivery_method IS NOT DISTINCT FROM v_delivery.delivery_method)
       AND (p_courier_contact IS NULL OR p_courier_contact IS NOT DISTINCT FROM v_delivery.courier_contact)
       AND (p_tracking_note IS NULL OR p_tracking_note IS NOT DISTINCT FROM v_delivery.tracking_note) THEN
      RETURN jsonb_build_object('success', true, 'status', v_order.status, 'changed', false);
    END IF;
  END IF;

  v_result := public.apply_order_status_transition(
    p_order_id, p_actor_id, p_new_status, p_delivery_fee, p_estimated_time,
    p_delivery_method, p_courier_contact, p_tracking_note
  );
  RETURN v_result || jsonb_build_object('changed', v_result->>'success' = 'true');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.transition_order_status(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_order_status(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT)
  TO service_role;

ALTER TABLE public.cart_items
  ADD COLUMN last_unkeyed_add_at TIMESTAMPTZ,
  ADD COLUMN last_unkeyed_add_quantity INTEGER;

CREATE FUNCTION public.add_marketplace_cart_item(
  p_customer_id UUID, p_product_id UUID, p_variant_id UUID, p_quantity INTEGER, p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_cart_id UUID;
  v_item public.cart_items%ROWTYPE;
  v_stock INTEGER;
  v_cached JSONB;
  v_key TEXT;
  v_fingerprint JSONB := jsonb_build_array(p_product_id, p_variant_id, p_quantity);
  v_now TIMESTAMPTZ;
BEGIN
  IF p_quantity IS NULL OR p_quantity NOT BETWEEN 1 AND 50 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Miqdor noto''g''ri.');
  END IF;

  INSERT INTO public.carts (user_id) VALUES (p_customer_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT id INTO v_cart_id FROM public.carts WHERE user_id = p_customer_id FOR UPDATE;

  IF p_idempotency_key IS NOT NULL THEN
    v_key := 'cart:add:' || p_customer_id::text || ':' || p_idempotency_key;
    SELECT value INTO v_cached FROM public.app_settings WHERE key = v_key;
    IF FOUND THEN
      RETURN jsonb_build_object('success', v_cached = v_fingerprint, 'conflict', v_cached <> v_fingerprint);
    END IF;
  END IF;

  SELECT v.stock_quantity INTO v_stock
  FROM public.product_variants v
  JOIN public.products p ON p.id = v.product_id
  JOIN public.stores s ON s.id = p.store_id
  WHERE v.id = p_variant_id AND p.id = p_product_id AND v.active AND p.is_active
    AND NOT p.is_archived AND p.moderation_status = 'approved' AND NOT p.hidden_due_to_reports
    AND s.status = 'active' AND s.verification_status = 'approved'
  FOR SHARE OF v, p, s;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'unavailable', true, 'message', 'Bu mahsulot hozir xarid uchun mavjud emas.');
  END IF;

  SELECT * INTO v_item FROM public.cart_items
  WHERE cart_id = v_cart_id AND variant_id = p_variant_id FOR UPDATE;

  v_now := clock_timestamp();
  IF p_idempotency_key IS NULL AND v_item.last_unkeyed_add_quantity = p_quantity
     AND v_item.last_unkeyed_add_at > v_now - interval '2 seconds' THEN
    RETURN jsonb_build_object('success', true);
  END IF;

  IF coalesce(v_item.quantity, 0) + p_quantity > v_stock THEN
    RETURN jsonb_build_object('success', false,
      'message', format('Ombordagi mavjud miqdordan (%s dona) ortiq qo''shib bo''lmaydi.', v_stock));
  END IF;

  INSERT INTO public.cart_items (cart_id, product_id, variant_id, quantity, last_unkeyed_add_at, last_unkeyed_add_quantity)
  VALUES (v_cart_id, p_product_id, p_variant_id, p_quantity,
    CASE WHEN p_idempotency_key IS NULL THEN v_now END,
    CASE WHEN p_idempotency_key IS NULL THEN p_quantity END)
  ON CONFLICT (cart_id, variant_id) DO UPDATE
  SET quantity = public.cart_items.quantity + EXCLUDED.quantity,
      last_unkeyed_add_at = EXCLUDED.last_unkeyed_add_at,
      last_unkeyed_add_quantity = EXCLUDED.last_unkeyed_add_quantity;

  IF v_key IS NOT NULL THEN
    INSERT INTO public.app_settings (key, value) VALUES (v_key, v_fingerprint);
  END IF;
  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.add_marketplace_cart_item(UUID, UUID, UUID, INTEGER, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_marketplace_cart_item(UUID, UUID, UUID, INTEGER, TEXT)
  TO service_role;

CREATE FUNCTION public.moderate_marketplace_store(
  p_store_id UUID, p_status TEXT, p_verification_status TEXT, p_rejection_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_store public.stores%ROWTYPE;
  v_status TEXT;
  v_verification TEXT;
  v_reason TEXT;
BEGIN
  SELECT * INTO v_store FROM public.stores WHERE id = p_store_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  v_status := coalesce(p_status, v_store.status);
  v_verification := coalesce(p_verification_status, v_store.verification_status);
  v_reason := CASE WHEN p_verification_status = 'approved' THEN NULL
                   ELSE coalesce(p_rejection_reason, v_store.rejection_reason) END;
  IF (v_status, v_verification, v_reason) IS NOT DISTINCT FROM
     (v_store.status, v_store.verification_status, v_store.rejection_reason) THEN
    RETURN jsonb_build_object('found', true, 'changed', false, 'name', v_store.name);
  END IF;

  UPDATE public.stores SET status = v_status, verification_status = v_verification,
    rejection_reason = v_reason, updated_at = now()
  WHERE id = p_store_id;

  IF v_status IS DISTINCT FROM v_store.status THEN
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (v_store.seller_id,
      CASE v_status WHEN 'suspended' THEN 'Do''kon faoliyati to''xtatildi' ELSE 'Do''kon qayta faollashtirildi' END,
      CASE v_status WHEN 'suspended' THEN 'Administrator do''koningizni vaqtincha to''xtatdi.' ELSE 'Do''koningiz qayta faollashtirildi.' END,
      'store', '/sotuvchi');
  END IF;

  IF (v_verification, v_reason) IS DISTINCT FROM (v_store.verification_status, v_store.rejection_reason) THEN
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (v_store.seller_id,
      CASE v_verification WHEN 'approved' THEN 'Do''kon tasdiqlandi' ELSE 'Do''kon tekshiruv holati yangilandi' END,
      CASE v_verification WHEN 'approved' THEN 'Do''koningiz NOMA tomonidan tasdiqlandi.'
        ELSE coalesce(v_reason, 'Do''koningiz tekshiruv holati yangilandi.') END,
      'store', '/sotuvchi');
  END IF;

  RETURN jsonb_build_object('found', true, 'changed', true, 'name', v_store.name);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.moderate_marketplace_store(UUID, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.moderate_marketplace_store(UUID, TEXT, TEXT, TEXT)
  TO service_role;

CREATE FUNCTION public.marketplace_order_analytics(p_store_id UUID)
RETURNS JSONB
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH bounds AS (
    SELECT (now() AT TIME ZONE 'Asia/Tashkent')::date AS today
  ), order_totals AS (
    SELECT count(*) AS count, count(*) FILTER (WHERE status = 'pending') AS pending,
           coalesce(sum(total_amount) FILTER (WHERE status NOT IN ('rejected', 'cancelled')), 0) AS revenue
    FROM public.orders o
    WHERE p_store_id IS NULL OR o.store_id = p_store_id
  ), order_days AS (
    SELECT (o.created_at AT TIME ZONE 'Asia/Tashkent')::date AS day,
           count(*) AS count,
           sum(o.total_amount) FILTER (WHERE o.status NOT IN ('rejected', 'cancelled')) AS revenue
    FROM public.orders o CROSS JOIN bounds b
    WHERE (p_store_id IS NULL OR o.store_id = p_store_id)
      AND o.created_at >= ((b.today - 6)::timestamp AT TIME ZONE 'Asia/Tashkent')
      AND o.created_at < ((b.today + 1)::timestamp AT TIME ZONE 'Asia/Tashkent')
    GROUP BY 1
  ), user_days AS (
    SELECT (p.created_at AT TIME ZONE 'Asia/Tashkent')::date AS day, count(*) AS count
    FROM public.profiles p CROSS JOIN bounds b
    WHERE p_store_id IS NULL
      AND p.created_at >= ((b.today - 6)::timestamp AT TIME ZONE 'Asia/Tashkent')
      AND p.created_at < ((b.today + 1)::timestamp AT TIME ZONE 'Asia/Tashkent')
    GROUP BY 1
  ), series AS (
    SELECT jsonb_agg(jsonb_build_object(
      'date', b.today - d.day_offset, 'label', to_char(b.today - d.day_offset, 'DD.MM'),
      'orders', coalesce(o.count, 0), 'revenue', coalesce(o.revenue, 0), 'users', coalesce(u.count, 0)
    ) ORDER BY b.today - d.day_offset) AS days
    FROM bounds b CROSS JOIN generate_series(0, 6) AS d(day_offset)
    LEFT JOIN order_days o ON o.day = b.today - d.day_offset
    LEFT JOIN user_days u ON u.day = b.today - d.day_offset
  )
  SELECT jsonb_build_object('totalOrders', t.count, 'pendingOrders', t.pending,
    'totalRevenue', t.revenue, 'dailySeries', s.days)
  FROM order_totals t CROSS JOIN series s;
$$;

REVOKE EXECUTE ON FUNCTION public.marketplace_order_analytics(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.marketplace_order_analytics(UUID) TO service_role;

CREATE TABLE public.telegram_callback_taps (
  bot_type TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  message_id BIGINT NOT NULL,
  callback_data TEXT NOT NULL CHECK (octet_length(callback_data) <= 64),
  update_id BIGINT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (bot_type, chat_id, message_id, callback_data)
);
ALTER TABLE public.telegram_callback_taps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.telegram_callback_taps FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.telegram_callback_taps TO service_role;
CREATE INDEX telegram_callback_taps_update_idx ON public.telegram_callback_taps (bot_type, update_id);
CREATE INDEX telegram_callback_taps_expiry_idx ON public.telegram_callback_taps (expires_at);

CREATE FUNCTION public.claim_telegram_callback(
  p_bot_type TEXT, p_chat_id TEXT, p_message_id BIGINT, p_callback_data TEXT, p_update_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  INSERT INTO public.telegram_callback_taps (bot_type, chat_id, message_id, callback_data, update_id, expires_at)
  VALUES (p_bot_type, p_chat_id, p_message_id, p_callback_data, p_update_id, clock_timestamp() + interval '90 seconds')
  ON CONFLICT (bot_type, chat_id, message_id, callback_data) DO UPDATE
  SET update_id = EXCLUDED.update_id, expires_at = EXCLUDED.expires_at
  WHERE public.telegram_callback_taps.expires_at <= clock_timestamp();
  RETURN FOUND;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_telegram_callback(TEXT, TEXT, BIGINT, TEXT, BIGINT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_telegram_callback(TEXT, TEXT, BIGINT, TEXT, BIGINT)
  TO service_role;

CREATE FUNCTION public.finish_telegram_callback_tap()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'completed' THEN
    UPDATE public.telegram_callback_taps
    SET expires_at = clock_timestamp() + interval '3 seconds'
    WHERE bot_type = NEW.bot_type AND update_id = NEW.update_id;
  ELSIF NEW.status = 'failed' THEN
    DELETE FROM public.telegram_callback_taps WHERE bot_type = NEW.bot_type AND update_id = NEW.update_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.finish_telegram_callback_tap() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER finish_telegram_callback_tap
  AFTER UPDATE OF status ON public.processed_updates
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.finish_telegram_callback_tap();

-- Serialize admin invitation changes with redemption for the same applicant.
CREATE FUNCTION public.set_seller_invitation(
  p_application_id UUID, p_actor_id UUID, p_code_hash TEXT,
  p_code_prefix TEXT, p_expires_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_application public.seller_applications%ROWTYPE;
  v_code_id UUID;
BEGIN
  PERFORM 1 FROM public.profiles p
  JOIN public.seller_applications a ON a.user_id = p.id
  WHERE a.id = p_application_id FOR UPDATE OF p;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;

  SELECT * INTO v_application FROM public.seller_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_found'); END IF;
  IF v_application.status = 'approved' THEN RETURN jsonb_build_object('status', 'already_approved'); END IF;

  IF p_code_hash IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.seller_invitation_codes
    WHERE application_id = p_application_id AND NOT is_used AND NOT is_revoked
      AND created_at > clock_timestamp() - interval '15 seconds'
  ) THEN
    RETURN jsonb_build_object('status', 'duplicate');
  END IF;

  UPDATE public.seller_invitation_codes SET is_revoked = true
  WHERE application_id = p_application_id AND NOT is_used AND NOT is_revoked;
  IF p_code_hash IS NULL THEN
    IF v_application.status = 'revoked' AND NOT FOUND THEN
      RETURN jsonb_build_object('status', 'duplicate');
    END IF;
    UPDATE public.seller_applications SET status = 'revoked' WHERE id = p_application_id;
    RETURN jsonb_build_object('status', 'revoked', 'email', v_application.email);
  END IF;

  INSERT INTO public.seller_invitation_codes
    (application_id, applicant_id, code_hash, code_prefix, expires_at, created_by_admin_id, created_at)
  VALUES (p_application_id, v_application.user_id, p_code_hash, p_code_prefix, p_expires_at, p_actor_id, now())
  RETURNING id INTO v_code_id;
  UPDATE public.seller_applications SET status = 'pending' WHERE id = p_application_id;

  RETURN jsonb_build_object('status', 'issued', 'code_id', v_code_id,
    'email', v_application.email, 'full_name', v_application.full_name);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_seller_invitation(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_seller_invitation(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ)
  TO service_role;

-- New Supabase projects can start without inherited Data API table grants.
-- Keep server tables service-only and let existing RLS policies govern client access.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.addresses, public.app_settings, public.audit_logs, public.auth_rate_limits,
  public.brands, public.cart_items, public.carts, public.categories, public.deliveries,
  public.feature_flags, public.jobs, public.notifications, public.notifications_outbox,
  public.order_items, public.orders, public.payment_events, public.payment_receipts,
  public.payment_records, public.payment_requests, public.processed_updates,
  public.product_variants, public.products, public.profiles, public.reviews,
  public.seller_applications, public.seller_invitation_codes, public.stores,
  public.subscriptions, public.telegram_link_codes
  TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.payment_events_id_seq TO service_role;

GRANT SELECT ON TABLE public.brands, public.categories, public.products, public.product_variants, public.reviews
  TO anon, authenticated;
GRANT SELECT ON TABLE public.profiles, public.carts, public.cart_items, public.orders,
  public.order_items, public.deliveries, public.notifications, public.payment_records,
  public.seller_applications TO authenticated;
GRANT UPDATE (quantity) ON public.cart_items TO authenticated;
GRANT DELETE ON public.cart_items TO authenticated;
GRANT UPDATE (is_read) ON public.notifications TO authenticated;
GRANT UPDATE (full_name, phone, avatar_url, updated_at) ON public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.products, public.product_variants TO authenticated;
GRANT INSERT ON TABLE public.reviews TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.addresses, public.favorites, public.recently_viewed
  TO authenticated;

-- Public catalog relationships need store metadata. Payout columns stay server-side.
DO $grants$
DECLARE
  v_store_columns TEXT;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO v_store_columns
  FROM pg_attribute
  WHERE attrelid = 'public.stores'::regclass AND attnum > 0 AND NOT attisdropped
    AND attname NOT IN ('card_encrypted', 'card_hash', 'card_key_version');
  EXECUTE format('GRANT SELECT (%s) ON public.stores TO anon, authenticated', v_store_columns);
END;
$grants$;
