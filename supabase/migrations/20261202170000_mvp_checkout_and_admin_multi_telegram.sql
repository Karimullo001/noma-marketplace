-- NOMA MVP: cash or card at hand-over and owner-controlled Telegram admin identity mapping.
DROP INDEX IF EXISTS public.idx_admin_users_profile_id_unique;
CREATE INDEX IF NOT EXISTS idx_admin_users_profile_id_idx
  ON public.admin_users(profile_id)
  WHERE profile_id IS NOT NULL;

ALTER TABLE public.payment_records
  DROP CONSTRAINT IF EXISTS payment_records_provider_check;

ALTER TABLE public.payment_records
  ADD CONSTRAINT payment_records_provider_check
  CHECK (provider = ANY (ARRAY['cash_on_delivery', 'card_on_delivery', 'click', 'payme']));

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_payment_method_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method = ANY (ARRAY['cash_on_delivery', 'card_on_delivery', 'click', 'payme']));

CREATE OR REPLACE FUNCTION public.checkout_cart(p_customer_id uuid, p_customer_name text, p_customer_phone text, p_delivery_city text, p_delivery_address text, p_delivery_notes text DEFAULT NULL::text, p_payment_method text DEFAULT 'cash_on_delivery'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'extensions', 'public', 'pg_temp'
AS $function$
DECLARE
  v_cart_id UUID;
  v_checkout_group_id UUID := uuid_generate_v4();
  v_store_rec RECORD;
  v_item RECORD;
  v_order_id UUID;
  v_order_number TEXT;
  v_subtotal NUMERIC(14,2);
  v_unit_price NUMERIC(14,2);
  v_created_orders JSONB := '[]'::jsonb;
  v_item_count INTEGER := 0;
BEGIN
  IF p_payment_method NOT IN ('cash_on_delivery', 'card_on_delivery') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Hozircha faqat yetkazib berilganda naqd/karta orqali to''lov mavjud.');
  END IF;

  SELECT id INTO v_cart_id FROM public.carts WHERE user_id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Savat topilmadi.');
  END IF;

  SELECT COUNT(*) INTO v_item_count FROM public.cart_items WHERE cart_id = v_cart_id;
  IF v_item_count = 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Savatingiz bo''sh.');
  END IF;

  FOR v_item IN
    SELECT
      ci.id AS cart_item_id,
      ci.quantity,
      pv.id AS variant_id,
      pv.stock_quantity,
      pv.size,
      pv.color,
      p.id AS product_id,
      p.name AS product_name,
      p.is_active,
      p.is_archived,
      s.id AS store_id,
      s.name AS store_name,
      s.status AS store_status
    FROM public.cart_items ci
    JOIN public.product_variants pv ON pv.id = ci.variant_id
    JOIN public.products p ON p.id = ci.product_id
    JOIN public.stores s ON s.id = p.store_id
    WHERE ci.cart_id = v_cart_id
    ORDER BY pv.id
    FOR UPDATE OF pv
  LOOP
    IF v_item.store_status <> 'active' OR v_item.is_active = FALSE OR v_item.is_archived = TRUE THEN
      RAISE EXCEPTION 'Mahsulot (%) hozirda sotuvda mavjud emas.', v_item.product_name;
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
      p_customer_name, p_customer_phone, p_delivery_city, p_delivery_address, p_delivery_notes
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
      JOIN public.product_variants pv ON pv.id = ci.variant_id
      JOIN public.products p ON p.id = ci.product_id
      WHERE ci.cart_id = v_cart_id AND p.store_id = v_store_rec.store_id
    LOOP
      v_unit_price := COALESCE(v_item.discount_price, v_item.base_price);
      v_subtotal := v_subtotal + (v_unit_price * v_item.quantity);

      UPDATE public.product_variants
      SET stock_quantity = stock_quantity - v_item.quantity
      WHERE id = v_item.variant_id;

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
        CASE WHEN jsonb_array_length(v_item.images) > 0 THEN v_item.images->>0 ELSE NULL END,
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
      p_customer_name || ' sizning do''koningizdan yangi buyurtma berdi.',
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

  DELETE FROM public.cart_items WHERE cart_id = v_cart_id;

  RETURN jsonb_build_object(
    'success', true,
    'checkout_group_id', v_checkout_group_id,
    'orders', v_created_orders
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'message', SQLERRM);
END;
$function$;
