-- NOMA: store approval is the only marketplace publication approval.
-- Product listings are published by sellers; admins retain hide/delete controls.
ALTER TABLE public.products
  ALTER COLUMN moderation_status SET DEFAULT 'approved';

UPDATE public.products
SET moderation_status = 'approved',
    moderation_reason = NULL
WHERE moderation_status = 'pending';

DROP POLICY IF EXISTS "Public reads live products from active stores" ON public.products;
CREATE POLICY "Public reads live products from active stores"
  ON public.products
  FOR SELECT
  TO anon, authenticated
  USING (
    (
      is_active = TRUE
      AND is_archived = FALSE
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
CREATE POLICY "Public reads variants of visible products"
  ON public.product_variants
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.products p
      JOIN public.stores s ON s.id = p.store_id
      WHERE p.id = product_variants.product_id
        AND p.is_active = TRUE
        AND p.is_archived = FALSE
        AND p.hidden_due_to_reports = FALSE
        AND s.status = 'active'
        AND s.verification_status = 'approved'
    )
    OR EXISTS (
      SELECT 1
      FROM public.products own_product
      WHERE own_product.id = product_variants.product_id
        AND own_product.store_id = public.current_store_id()
    )
    OR public.is_admin()
  );

COMMENT ON COLUMN public.products.moderation_status IS
  'Legacy moderation metadata only; public visibility is controlled by store approval, product active/archive flags and report hiding.';

-- A unique idempotency record makes retry and concurrent checkout requests safe.
CREATE TABLE IF NOT EXISTS public.checkout_idempotency (
  customer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'completed')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, idempotency_key),
  CHECK (char_length(idempotency_key) BETWEEN 16 AND 128),
  CHECK (
    (status = 'processing' AND result IS NULL)
    OR (status = 'completed' AND result IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_checkout_idempotency_created_at
  ON public.checkout_idempotency(created_at);

ALTER TABLE public.checkout_idempotency ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkout_idempotency FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.checkout_idempotency TO service_role;

-- Remove the old callable signature so all server checkouts use the idempotent RPC.
DROP FUNCTION IF EXISTS public.checkout_cart(uuid, text, text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.checkout_cart(
  p_customer_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_delivery_city text,
  p_delivery_address text,
  p_delivery_notes text DEFAULT NULL::text,
  p_payment_method text DEFAULT 'cash_on_delivery'::text,
  p_idempotency_key text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'extensions', 'public', 'pg_temp'
AS $function$
DECLARE
  v_cart_id uuid;
  v_checkout_group_id uuid := uuid_generate_v4();
  v_store_rec record;
  v_item record;
  v_order_id uuid;
  v_order_number text;
  v_subtotal numeric(14,2);
  v_unit_price numeric(14,2);
  v_created_orders jsonb := '[]'::jsonb;
  v_cart_item_count integer := 0;
  v_valid_item_count integer := 0;
  v_claim_inserted integer := 0;
  v_idempotency_status text;
  v_idempotency_result jsonb;
  v_result jsonb;
BEGIN
  IF p_customer_id IS NULL THEN
    RAISE EXCEPTION 'Xaridor aniqlanmadi.';
  END IF;

  IF p_idempotency_key IS NULL
     OR p_idempotency_key !~ '^[A-Za-z0-9._:-]{16,128}$' THEN
    RAISE EXCEPTION 'Buyurtma so''rovi identifikatori noto''g''ri.';
  END IF;

  IF p_payment_method IS NULL
     OR p_payment_method NOT IN ('cash_on_delivery', 'card_on_delivery') THEN
    RAISE EXCEPTION 'Hozircha faqat yetkazib berishda naqd yoki karta orqali to''lov mavjud.';
  END IF;

  IF length(trim(COALESCE(p_customer_name, ''))) < 2
     OR length(trim(COALESCE(p_customer_phone, ''))) < 8
     OR length(trim(COALESCE(p_delivery_city, ''))) < 2
     OR length(trim(COALESCE(p_delivery_address, ''))) < 5 THEN
    RAISE EXCEPTION 'Aloqa va yetkazib berish ma''lumotlarini tekshiring.';
  END IF;

  -- The unique insert serializes requests sharing the same customer/key.
  -- A competing request waits; after commit it receives the saved result.
  INSERT INTO public.checkout_idempotency (
    customer_id, idempotency_key, status, result
  )
  VALUES (p_customer_id, p_idempotency_key, 'processing', NULL)
  ON CONFLICT (customer_id, idempotency_key) DO NOTHING;

  GET DIAGNOSTICS v_claim_inserted = ROW_COUNT;

  SELECT status, result
  INTO v_idempotency_status, v_idempotency_result
  FROM public.checkout_idempotency
  WHERE customer_id = p_customer_id
    AND idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF v_claim_inserted = 0 THEN
    IF v_idempotency_status = 'completed' AND v_idempotency_result IS NOT NULL THEN
      RETURN v_idempotency_result || jsonb_build_object('idempotent_replay', true);
    END IF;

    RAISE EXCEPTION 'Ushbu buyurtma so''rovi hozir qayta ishlanmoqda. Birozdan keyin tekshiring.';
  END IF;

  SELECT id
  INTO v_cart_id
  FROM public.carts
  WHERE user_id = p_customer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Savat topilmadi.';
  END IF;

  SELECT COUNT(*) INTO v_cart_item_count
  FROM public.cart_items
  WHERE cart_id = v_cart_id;

  IF v_cart_item_count = 0 THEN
    RAISE EXCEPTION 'Savatingiz bo''sh.';
  END IF;

  SELECT COUNT(*) INTO v_valid_item_count
  FROM public.cart_items ci
  JOIN public.product_variants pv
    ON pv.id = ci.variant_id AND pv.product_id = ci.product_id
  JOIN public.products p ON p.id = ci.product_id
  JOIN public.stores s ON s.id = p.store_id
  WHERE ci.cart_id = v_cart_id;

  IF v_valid_item_count <> v_cart_item_count THEN
    RAISE EXCEPTION 'Savatingizdagi ayrim mahsulotlar endi mavjud emas. Savatni yangilang.';
  END IF;

  -- Lock variants, products and stores while validating and reserving stock.
  FOR v_item IN
    SELECT
      ci.quantity,
      pv.id AS variant_id,
      pv.stock_quantity,
      pv.active AS variant_active,
      pv.size,
      pv.color,
      p.id AS product_id,
      p.name AS product_name,
      p.is_active,
      p.is_archived,
      p.hidden_due_to_reports,
      p.base_price,
      p.discount_price,
      p.images,
      s.id AS store_id,
      s.name AS store_name,
      s.status AS store_status,
      s.verification_status AS store_verification_status
    FROM public.cart_items ci
    JOIN public.product_variants pv
      ON pv.id = ci.variant_id AND pv.product_id = ci.product_id
    JOIN public.products p ON p.id = ci.product_id
    JOIN public.stores s ON s.id = p.store_id
    WHERE ci.cart_id = v_cart_id
    ORDER BY pv.id
    FOR UPDATE OF pv, p, s
  LOOP
    IF v_item.quantity <= 0
       OR v_item.variant_active IS DISTINCT FROM TRUE
       OR v_item.store_status <> 'active'
       OR v_item.store_verification_status <> 'approved'
       OR v_item.is_active IS DISTINCT FROM TRUE
       OR v_item.is_archived IS DISTINCT FROM FALSE
       OR v_item.hidden_due_to_reports IS DISTINCT FROM FALSE THEN
      RAISE EXCEPTION 'Mahsulot (%) hozir xarid uchun mavjud emas.', v_item.product_name;
    END IF;

    IF v_item.stock_quantity < v_item.quantity THEN
      RAISE EXCEPTION 'Mahsulot "%" (% / %) omborda yetarli emas. Mavjud: % dona.',
        v_item.product_name, v_item.size, v_item.color, v_item.stock_quantity;
    END IF;
  END LOOP;

  FOR v_store_rec IN
    SELECT DISTINCT s.id AS store_id, s.seller_id, s.name AS store_name
    FROM public.cart_items ci
    JOIN public.products p ON p.id = ci.product_id
    JOIN public.stores s ON s.id = p.store_id
    WHERE ci.cart_id = v_cart_id
      AND s.status = 'active'
      AND s.verification_status = 'approved'
    ORDER BY s.id
  LOOP
    v_subtotal := 0;
    v_order_number := 'NOM-' || UPPER(SUBSTRING(REPLACE(uuid_generate_v4()::text, '-', ''), 1, 8));

    INSERT INTO public.orders (
      order_number, checkout_group_id, customer_id, store_id, status,
      subtotal, delivery_fee, total_amount, payment_method, payment_status,
      customer_name, customer_phone, delivery_city, delivery_address, delivery_notes
    ) VALUES (
      v_order_number, v_checkout_group_id, p_customer_id, v_store_rec.store_id, 'pending',
      0, 0, 0, p_payment_method, 'unpaid',
      trim(p_customer_name), trim(p_customer_phone), trim(p_delivery_city),
      trim(p_delivery_address), NULLIF(trim(COALESCE(p_delivery_notes, '')), '')
    ) RETURNING id INTO v_order_id;

    FOR v_item IN
      SELECT
        ci.quantity,
        pv.id AS variant_id,
        pv.size,
        pv.color,
        p.id AS product_id,
        p.name AS product_name,
        p.base_price,
        p.discount_price,
        p.images
      FROM public.cart_items ci
      JOIN public.product_variants pv
        ON pv.id = ci.variant_id AND pv.product_id = ci.product_id
      JOIN public.products p ON p.id = ci.product_id
      WHERE ci.cart_id = v_cart_id
        AND p.store_id = v_store_rec.store_id
      ORDER BY pv.id
    LOOP
      v_unit_price := COALESCE(v_item.discount_price, v_item.base_price);
      v_subtotal := v_subtotal + (v_unit_price * v_item.quantity);

      UPDATE public.product_variants
      SET stock_quantity = stock_quantity - v_item.quantity
      WHERE id = v_item.variant_id
        AND active = TRUE
        AND stock_quantity >= v_item.quantity;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Mahsulot "%" uchun ombor qoldig''i o''zgardi. Savatni yangilang.', v_item.product_name;
      END IF;

      UPDATE public.products
      SET sales_count = sales_count + v_item.quantity
      WHERE id = v_item.product_id;

      INSERT INTO public.order_items (
        order_id, product_id, variant_id, product_name, product_image,
        size, color, unit_price, quantity, total_price
      ) VALUES (
        v_order_id,
        v_item.product_id,
        v_item.variant_id,
        v_item.product_name,
        CASE
          WHEN jsonb_typeof(COALESCE(v_item.images, '[]'::jsonb)) = 'array'
           AND jsonb_array_length(COALESCE(v_item.images, '[]'::jsonb)) > 0
          THEN v_item.images->>0
          ELSE NULL
        END,
        v_item.size,
        v_item.color,
        v_unit_price,
        v_item.quantity,
        v_unit_price * v_item.quantity
      );
    END LOOP;

    UPDATE public.orders
    SET subtotal = v_subtotal, total_amount = v_subtotal
    WHERE id = v_order_id;

    INSERT INTO public.deliveries (order_id, delivery_fee)
    VALUES (v_order_id, 0);

    INSERT INTO public.payment_records (order_id, provider, amount, currency, status)
    VALUES (v_order_id, p_payment_method, v_subtotal, 'UZS', 'unpaid');

    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_store_rec.seller_id,
      'Yangi buyurtma: ' || v_order_number,
      trim(p_customer_name) || ' sizning do''koningizdan yangi buyurtma berdi.',
      'order',
      '/sotuvchi/buyurtmalar'
    );

    v_created_orders := v_created_orders || jsonb_build_object(
      'id', v_order_id,
      'order_number', v_order_number,
      'store_id', v_store_rec.store_id,
      'store_name', v_store_rec.store_name,
      'subtotal', v_subtotal
    );
  END LOOP;

  IF jsonb_array_length(v_created_orders) = 0 THEN
    RAISE EXCEPTION 'Tasdiqlangan do''konlardan xarid qilinadigan mahsulot topilmadi.';
  END IF;

  DELETE FROM public.cart_items
  WHERE cart_id = v_cart_id;

  v_result := jsonb_build_object(
    'success', true,
    'checkout_group_id', v_checkout_group_id,
    'orders', v_created_orders,
    'idempotent_replay', false
  );

  UPDATE public.checkout_idempotency
  SET status = 'completed',
      result = v_result,
      updated_at = now()
  WHERE customer_id = p_customer_id
    AND idempotency_key = p_idempotency_key;

  RETURN v_result;
EXCEPTION WHEN OTHERS THEN
  -- Any error rolls back the idempotency claim, orders, and stock changes.
  RETURN jsonb_build_object('success', false, 'message', SQLERRM);
END;
$function$;

REVOKE ALL ON FUNCTION public.checkout_cart(uuid, text, text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_cart(uuid, text, text, text, text, text, text, text)
  TO service_role;
