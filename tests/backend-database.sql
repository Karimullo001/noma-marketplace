-- Synthetic fixture. Run against a fully migrated disposable database.
DO $test$
<<backend>>
DECLARE
  buyer UUID := gen_random_uuid();
  seller UUID := gen_random_uuid();
  outsider UUID := gen_random_uuid();
  store_id UUID := gen_random_uuid();
  category_id UUID := gen_random_uuid();
  product_id UUID := gen_random_uuid();
  variant_id UUID := gen_random_uuid();
  cart_id UUID := gen_random_uuid();
  order_id UUID;
  request_id UUID := gen_random_uuid();
  checkout JSONB;
  replay JSONB;
  decision JSONB;
  notice_count INTEGER;
  application_id UUID := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
    (buyer, buyer::text || '@example.invalid', '{}'),
    (seller, seller::text || '@example.invalid', '{}'),
    (outsider, outsider::text || '@example.invalid', '{}');
  UPDATE public.profiles SET role = 'seller' WHERE id = seller;
  INSERT INTO public.stores (id, seller_id, name, slug, description, address, category, phone, verification_status)
    VALUES (store_id, seller, 'Test store', store_id::text, 'Test', 'Test address', 'unisex', '+998901234567', 'pending');
  decision := public.moderate_marketplace_store(store_id, NULL, 'approved', NULL);
  ASSERT decision->>'changed' = 'true', decision::text;
  decision := public.moderate_marketplace_store(store_id, NULL, 'approved', NULL);
  ASSERT decision->>'changed' = 'false', decision::text;
  ASSERT (SELECT count(*) FROM public.notifications WHERE user_id = seller AND type = 'store') = 1;
  INSERT INTO public.categories (id, name, slug) VALUES (category_id, 'Test category', category_id::text);
  INSERT INTO public.products (id, store_id, category_id, name, slug, description, gender, base_price, moderation_status)
    VALUES (product_id, store_id, category_id, 'Test product', product_id::text, 'Test', 'unisex', 20000, 'approved');
  INSERT INTO public.product_variants (id, product_id, size, color, stock_quantity)
    VALUES (variant_id, product_id, 'M', 'White', 4);
  decision := public.add_marketplace_cart_item(buyer, product_id, variant_id, 2, NULL);
  ASSERT decision->>'success' = 'true', decision::text;
  decision := public.add_marketplace_cart_item(buyer, product_id, variant_id, 2, NULL);
  ASSERT decision->>'success' = 'true', decision::text;
  SELECT id INTO cart_id FROM public.carts WHERE user_id = buyer;
  ASSERT (SELECT quantity FROM public.cart_items c WHERE c.cart_id = backend.cart_id) = 2, 'Double tap changed cart twice';
  decision := public.add_marketplace_cart_item(buyer, product_id, variant_id, 3, 'not-enough-stock');
  ASSERT decision->>'success' = 'false', 'Cart must enforce stock on incremental additions';


  checkout := public.checkout_marketplace_order(buyer, 'Test Buyer', '+998901234567', 'Namangan',
    'Test address', NULL, 'card_on_delivery', 'pickup', NULL, NULL, 'synthetic-card');
  ASSERT (checkout #>> '{result,success}') = 'false', 'Card checkout must require a configured store card';
  UPDATE public.stores SET delivery_mode='delivery', card_encrypted = 'synthetic', card_key_version = 'v1' WHERE id = store_id;
  checkout := public.checkout_marketplace_order(buyer, 'Test Buyer', '+998901234567', 'Namangan',
      'Test address', NULL, 'card_on_delivery', 'pickup', NULL, NULL, 'synthetic-card');
  ASSERT checkout #>> '{result,success}'='false' AND checkout #>> '{result,message}' LIKE 'Do‘kon bu%', checkout::text;
  ASSERT (SELECT stock_quantity FROM public.product_variants WHERE id=variant_id)=4;
  UPDATE public.stores SET delivery_mode='both' WHERE id=store_id;
  INSERT INTO public.specialist_coupons(telegram_id,expires_at) VALUES (buyer::text,now()+interval '1 day');
  ASSERT (public.get_ai_stylist_usage(buyer)->>'specialistDiscountAvailable')='false';
  checkout := public.checkout_marketplace_order(buyer, 'Test Buyer', '+998901234567', 'Namangan',
    'Test address', NULL, 'card_on_delivery', 'pickup', NULL, NULL, 'synthetic-card');
  ASSERT (checkout #>> '{result,success}') = 'true', checkout::text;
  order_id := (checkout #>> '{result,orders,0,id}')::uuid;

  ASSERT (SELECT total_amount=40000 FROM public.orders WHERE id=backend.order_id);
  ASSERT (SELECT status='active' FROM public.specialist_coupons WHERE telegram_id=buyer::text);
  replay := public.checkout_marketplace_order(buyer, 'Test Buyer', '+998901234567', 'Namangan',
    'Test address', NULL, 'card_on_delivery', 'pickup', NULL, NULL, 'synthetic-card');
  ASSERT replay->>'replayed' = 'true' AND replay->'result' = checkout->'result', replay::text;
  replay := public.checkout_marketplace_order(buyer, 'Test Buyer', '+998901234567', 'Namangan',
    'Other address', NULL, 'cash_on_delivery', 'pickup', NULL, NULL, 'synthetic-card');
  ASSERT replay->>'conflict' = 'true', replay::text;
  ASSERT (SELECT stock_quantity FROM public.product_variants WHERE id = variant_id) = 2, 'Stock changed more than once';
  ASSERT (SELECT count(*) FROM public.payment_records p WHERE p.order_id = backend.order_id) = 1, 'One checkout payment record';
  ASSERT NOT EXISTS (SELECT 1 FROM public.cart_items c WHERE c.cart_id = backend.cart_id), 'Checkout emptied the cart';

  decision := public.transition_order_status(order_id, outsider, 'accepted');
  ASSERT decision->>'success' = 'false', 'Another seller/customer cannot change order';
  decision := public.transition_order_status(order_id, seller, 'accepted');
  ASSERT decision->>'success' = 'true', decision::text;
  SELECT count(*) INTO notice_count FROM public.notifications WHERE user_id = buyer;
  decision := public.transition_order_status(order_id, seller, 'accepted');
  ASSERT decision->>'success' = 'true', decision::text;
  ASSERT (SELECT count(*) FROM public.notifications WHERE user_id = buyer) = notice_count, 'Duplicate seller tap created notification';
  decision := public.transition_order_status(order_id, buyer, 'cancelled');
  ASSERT decision->>'success' = 'true', decision::text;
  decision := public.transition_order_status(order_id, buyer, 'cancelled');
  ASSERT decision->>'success' = 'true', 'Cancellation retry should return the original state';
  ASSERT (SELECT stock_quantity FROM public.product_variants WHERE id = variant_id) = 4, 'Cancellation must restore stock once';

  decision := public.add_marketplace_cart_item(buyer, product_id, variant_id, 1, 'delivery-cart');
  ASSERT decision->>'success' = 'true', decision::text;
  checkout := public.checkout_marketplace_order(buyer, 'Test Buyer', '+998901234567', 'Namangan',
    'Test delivery address', 'Test note', 'card_on_delivery', 'delivery', 41.01, 71.02, 'synthetic-delivery');
  ASSERT checkout #>> '{result,success}' = 'true', checkout::text;
  order_id := (checkout #>> '{result,orders,0,id}')::uuid;
  ASSERT EXISTS (SELECT 1 FROM public.deliveries d
    WHERE d.order_id = backend.order_id AND latitude = 41.01 AND longitude = 71.02);
  ASSERT EXISTS (SELECT 1 FROM public.addresses
    WHERE user_id = buyer AND latitude = 41.01 AND longitude = 71.02 AND is_default);
  decision := public.transition_order_status(order_id, seller, 'rejected');
  ASSERT decision->>'success' = 'true', decision::text;
  ASSERT (SELECT stock_quantity FROM public.product_variants WHERE id = variant_id) = 4, 'Rejection must restore stock once';

  -- Analytics must cover all orders even when the list endpoint returns only 30.
  INSERT INTO public.orders (order_number, checkout_group_id, customer_id, store_id,
    subtotal, total_amount, customer_name, customer_phone, delivery_address, created_at)
  SELECT 'fixture-' || gen_random_uuid()::text, gen_random_uuid(), buyer, store_id,
    15000, 15000, 'Test Buyer', '+998901234567', 'Test address', now()
  FROM generate_series(1, 31);
  decision := public.marketplace_order_analytics(store_id);
  ASSERT decision->>'totalOrders' = '33' AND decision->>'pendingOrders' = '31', decision::text;
  ASSERT (decision->>'totalRevenue')::numeric = 465000, decision::text;
  ASSERT jsonb_array_length(decision->'dailySeries') = 7;

  INSERT INTO public.seller_applications (id, user_id, full_name, email)
    VALUES (application_id, outsider, 'Test applicant', 'applicant@example.invalid');
  decision := public.set_seller_invitation(application_id, NULL, 'synthetic-code-hash', 'test', now() + interval '1 hour');
  ASSERT decision->>'status' = 'issued', decision::text;
  decision := public.set_seller_invitation(application_id, NULL, 'different-code-hash', 'test', now() + interval '1 hour');
  ASSERT decision->>'status' = 'duplicate', decision::text;
  decision := public.redeem_seller_invitation_code(buyer, 'synthetic-code-hash');
  ASSERT decision->>'success' = 'false', 'Invitation belongs to a single applicant';
  decision := public.redeem_seller_invitation_code(outsider, 'synthetic-code-hash');
  ASSERT decision->>'success' = 'true', decision::text;
  decision := public.redeem_seller_invitation_code(outsider, 'synthetic-code-hash');
  ASSERT decision->>'success' = 'false', 'Invitation is single use';

  ASSERT public.claim_processed_update('customer', 800001, 90);
  ASSERT NOT public.claim_processed_update('customer', 800001, 90);
  ASSERT public.claim_telegram_callback('customer', '901', 10, 'my_orders', 800001);
  ASSERT NOT public.claim_telegram_callback('customer', '901', 10, 'my_orders', 800002);
  ASSERT public.claim_telegram_callback('seller', '901', 10, 'my_orders', 800001);
  ASSERT public.fail_processed_update('customer', 800001, 'synthetic retry');
  ASSERT public.claim_telegram_callback('customer', '901', 10, 'my_orders', 800002);

  INSERT INTO public.payment_requests (id, token, telegram_id, kind, plan, amount_uzs, reference_code, expires_at)
    VALUES (request_id, request_id::text, '901', 'ai_plan', 'standard', 29000, 'NM-TST22', now() + interval '1 hour');
  decision := public.submit_payment_receipt('902', 'NM-TST22', 'test-file', request_id::text, 'document', ARRAY['701']);
  ASSERT decision->>'status' = 'not_found', 'A different owner cannot submit the receipt';
  decision := public.submit_payment_receipt('901', 'NM-TST22', 'test-file', request_id::text, 'document', ARRAY['701']);
  ASSERT decision->>'status' = 'submitted', decision::text;
  decision := public.submit_payment_receipt('901', 'NM-TST22', 'test-file', request_id::text, 'document', ARRAY['701']);
  ASSERT decision->>'status' = 'already_submitted', decision::text;
  ASSERT (SELECT count(*) FROM public.payment_receipts r WHERE r.request_id = backend.request_id) = 1;
  ASSERT (SELECT count(*) FROM public.notifications_outbox WHERE dedupe_key = 'pay_receipt:' || request_id::text || ':701') = 1;

  decision := public.approve_payment_request(request_id, '701');
  ASSERT decision->>'success' = 'true', decision::text;
  decision := public.approve_payment_request(request_id, '701');
  ASSERT decision->>'already_decided' = 'true', decision::text;
  ASSERT (SELECT count(*) FROM public.payments p WHERE p.request_id = backend.request_id) = 1;
  ASSERT (SELECT count(*) FROM public.payment_events p WHERE p.request_id = backend.request_id AND event_type = 'approved') = 1;
  ASSERT NOT has_function_privilege('authenticated', 'public.approve_payment_request(uuid,text)', 'EXECUTE');
END;
$test$;
