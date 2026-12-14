-- Disposable fixture; each test run rolls back.
BEGIN;
DO $$
DECLARE
  buyer uuid := gen_random_uuid(); seller uuid := gen_random_uuid(); outsider uuid := gen_random_uuid();
  shop uuid := gen_random_uuid(); ord uuid := gen_random_uuid(); second_ord uuid := gen_random_uuid();
  claim uuid := gen_random_uuid(); result jsonb;
BEGIN
  INSERT INTO auth.users(id,email,raw_user_meta_data) SELECT id,id::text||'@example.invalid','{}' FROM unnest(ARRAY[buyer,seller,outsider]) id;
  UPDATE public.profiles SET telegram_chat_id='101' WHERE id=buyer;
  UPDATE public.profiles SET telegram_chat_id='102' WHERE id=seller;
  UPDATE public.profiles SET role='seller' WHERE id=seller;
  INSERT INTO public.stores(id,seller_id,name,slug,description,address,category,phone,card_encrypted,card_key_version,card_hash)
    VALUES(shop,seller,'Fixture',shop::text,'Test shop','Test address','Libos','+998901234567','synthetic','v1','synthetic');
  INSERT INTO public.orders(id,order_number,checkout_group_id,customer_id,store_id,status,subtotal,total_amount,payment_method,customer_name,customer_phone,delivery_address)
    SELECT id,id::text,gen_random_uuid(),buyer,shop,'accepted',20000,20000,'card_on_delivery','Buyer','+998901234567','Test address' FROM unnest(ARRAY[ord, second_ord]) id;
  BEGIN
    UPDATE public.orders SET total_amount=19000 WHERE id=ord;
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Accepted card order changed its payable amount';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;
  ASSERT (public.review_order_transfer(ord, outsider,'submit','BANK-01234',20000,claim)->>'ok')='false';
  ASSERT (public.review_order_transfer(ord, buyer,'submit','BANK-01234',10000,claim)->>'ok')='false';
  ASSERT (public.review_order_transfer(ord, buyer,'submit','BANK-01234',20000,claim)->>'ok')='true';
  ASSERT (public.review_order_transfer(ord, buyer,'submit','BANK-01234',20000,claim)->>'ok')='true';
  ASSERT (public.review_order_transfer(ord, buyer,'approve','BANK-01234',20000,claim)->>'ok')='false';
  ASSERT (public.review_order_transfer(ord, seller,'approve','BANK-01234',20000,gen_random_uuid())->>'ok')='false';
  ASSERT (SELECT payment_status FROM public.orders WHERE id=ord)='pending';
  ASSERT (public.review_order_transfer(ord, seller,'approve','BANK-01234',20000,claim)->>'ok')='true';
  ASSERT (public.review_order_transfer(ord, seller,'approve','BANK-01234',20000,claim)->>'ok')='true';
  ASSERT (SELECT payment_status FROM public.orders WHERE id=ord)='paid';
  claim := gen_random_uuid();
  ASSERT (public.review_order_transfer(second_ord,buyer,'submit','BANK-01234',20000,claim)->>'ok')='true';
  ASSERT (public.review_order_transfer(second_ord,seller,'approve','BANK-01234',20000,claim)->>'ok')='false';
  ASSERT (public.review_order_transfer(second_ord,seller,'reject','BANK-01234',20000,claim)->>'ok')='true';
  ASSERT (public.review_order_transfer(second_ord,buyer,'submit','BANK-01234',20000,claim)->>'ok')='false';
  ASSERT (public.review_order_transfer(second_ord,buyer,'submit','BANK-56789',20000,gen_random_uuid())->>'ok')='true';
  ASSERT (SELECT count(*) FROM public.notifications_outbox WHERE dedupe_key='order-transfer:'||claim::text||':reject') = 1;
  INSERT INTO public.orders(id,order_number,checkout_group_id,customer_id,store_id,status,subtotal,total_amount,payment_method,customer_name,customer_phone,delivery_address)
    VALUES(claim,claim::text,gen_random_uuid(),buyer,shop,'pending',20000,17000,'card_on_delivery','Buyer','+998901234567','Test address');
  ASSERT (public.transition_order_status(claim,seller,'accepted',1000)->>'success')='true';
  ASSERT (SELECT total_amount FROM public.orders WHERE id=claim)=18000, 'Seller acceptance lost the Specialist discount';
  ASSERT (public.transition_order_status(claim,seller,'preparing')->>'success')='true';
  ASSERT (SELECT total_amount FROM public.orders WHERE id=claim)=18000;
  ASSERT NOT has_function_privilege('authenticated','public.review_order_transfer(uuid,uuid,text,text,numeric,uuid)','execute');
END;
$$;
DO $$
DECLARE
  buyer uuid := gen_random_uuid(); req uuid; next_req uuid; r jsonb;
BEGIN
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(buyer,buyer::text||'@example.invalid','{}');
  req := (public.create_ai_stylist_payment(buyer,'standard')->>'id')::uuid;
  next_req := (public.create_ai_stylist_payment(buyer,'pack_20')->>'id')::uuid;
  PERFORM public.submit_ai_stylist_receipt(buyer,req,'ai/test1','hash1');
  PERFORM public.submit_ai_stylist_receipt(buyer,next_req,'ai/test2','hash2');
  ASSERT (public.confirm_web_subscription_transfer(req,'admin',10000,'BANK-11234','recipient-key')->>'success')='false';
  ASSERT (public.confirm_web_subscription_transfer(req,'admin',29000,'BANK-11234','recipient-key')->>'success')='true';
  ASSERT (public.confirm_web_subscription_transfer(req,'admin',29000,'BANK-11234','recipient-key')->>'success')='true';
  ASSERT (public.confirm_web_subscription_transfer(next_req,'admin',15000,'BANK11234','recipient-key')->>'success')='false';
  ASSERT (SELECT status FROM public.payment_requests WHERE id=next_req)='submitted';
END;
$$;

-- Exercise the same role as the subscription API, including its first balance read.
SELECT set_config('noma.test_monthly_buyer', gen_random_uuid()::text, true);
INSERT INTO public.subscriptions (owner_type, owner_id, kind, plan, status, period_start, period_end)
VALUES ('user', current_setting('noma.test_monthly_buyer'), 'ai_plan', 'standard', 'active', now(), now() + interval '30 days');
INSERT INTO public.ai_look_balances (telegram_id, trial_remaining)
VALUES (current_setting('noma.test_monthly_buyer'), 0);
SET LOCAL ROLE service_role;
DO $$
DECLARE
  buyer uuid := gen_random_uuid();
  reserved jsonb;
BEGIN
  ASSERT public.get_ai_stylist_usage(buyer)->>'remainingTrials' = '3';
  reserved := public.reserve_ai_stylist_look(buyer, false, 'test-model', 'test-model');
  ASSERT reserved->>'balance_type' = 'trial';
  ASSERT public.get_ai_stylist_usage(buyer)->>'remainingTrials' = '2';
  ASSERT public.refund_look((reserved->>'usage_id')::uuid);
  ASSERT public.get_ai_stylist_usage(buyer)->>'remainingTrials' = '3';
  buyer := current_setting('noma.test_monthly_buyer')::uuid;
  reserved := public.reserve_ai_stylist_look(buyer, false, 'test-model', 'test-model');
  ASSERT reserved->>'balance_type' = 'monthly';
  ASSERT public.get_ai_stylist_usage(buyer)->>'monthlyRemaining' = '59';
  ASSERT public.refund_look((reserved->>'usage_id')::uuid);
  ASSERT public.get_ai_stylist_usage(buyer)->>'monthlyRemaining' = '60';
END;
$$;
RESET ROLE;
ROLLBACK;
