BEGIN;
DO $$
DECLARE
  buyer uuid := gen_random_uuid(); seller uuid := gen_random_uuid();
  shop uuid := gen_random_uuid(); pickup uuid := gen_random_uuid();
  claim uuid := gen_random_uuid();
  card uuid := gen_random_uuid(); cash uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email,raw_user_meta_data)
    SELECT id,id::text||'@example.invalid','{}' FROM unnest(ARRAY[buyer,seller]) id;
  UPDATE public.profiles SET role='seller' WHERE id=seller;
  INSERT INTO public.stores(id,seller_id,name,slug,description,address,category,phone,card_encrypted,card_key_version)
    VALUES(shop,seller,'Fixture',shop::text,'Test shop','Test address','Libos','+998901234567','synthetic','v1');
  INSERT INTO public.orders(id,order_number,checkout_group_id,customer_id,store_id,status,subtotal,total_amount,payment_method,customer_name,customer_phone,delivery_address,fulfillment_type)
    SELECT id,id::text,gen_random_uuid(),buyer,shop,'ready',20000,20000,
      CASE WHEN id=card THEN 'card_on_delivery' ELSE 'cash_on_delivery' END,
      'Buyer','+998901234567','Test address',CASE WHEN id=pickup THEN 'pickup' ELSE 'delivery' END
    FROM unnest(ARRAY[card,cash,pickup]) id;
  INSERT INTO public.payment_records(order_id,provider,amount) SELECT id,payment_method,total_amount FROM public.orders WHERE store_id=shop;
  SET LOCAL ROLE service_role;
  ASSERT public.transition_order_status(card,seller,'shipped',NULL,NULL,NULL,NULL,'Taxi 123')->>'success'='false';
  ASSERT public.transition_order_status(card,buyer,'delivered')->>'success'='false','Unpaid transfer completed';
  ASSERT public.transition_order_status(card,seller,'delivered')->>'success'='false';
  ASSERT public.review_order_transfer(card,buyer,'submit','CARD-12345',20000,claim)->>'ok'='true';
  ASSERT public.transition_order_status(card,seller,'delivered')->>'success'='false';
  ASSERT public.review_order_transfer(card,seller,'approve','CARD-12345',20000,claim)->>'ok'='true';
  ASSERT public.transition_order_status(card,seller,'shipped',NULL,NULL,NULL,NULL,'Taxi 123')->>'success'='true';
  ASSERT public.transition_order_status(card,seller,'delivered')->>'success'='true';
  ASSERT public.transition_order_status(pickup,seller,'shipped')->>'success'='false','Pickup sent to courier';
  ASSERT public.transition_order_status(pickup,seller,'delivered',1000)->>'success'='false';
  ASSERT public.transition_order_status(pickup,seller,'delivered')->>'success'='true';
  ASSERT public.transition_order_status(pickup,buyer,'cash_received')->>'success'='false';
  ASSERT public.transition_order_status(pickup,seller,'cash_received')->>'success'='true';
  ASSERT public.transition_order_status(pickup,seller,'cash_received')->>'changed'='false';
  ASSERT public.transition_order_status(cash,seller,'shipped',2000)->>'success'='false';
  UPDATE public.orders SET status='preparing',fulfillment_type='pickup',requires_pickup_code=true WHERE id=cash;
  ASSERT public.transition_order_status(cash,seller,'ready')->>'success'='true';
  ASSERT public.seller_fulfill_order(cash,seller,'delivered','wrong')->>'success'='false';
  ASSERT public.seller_fulfill_order(cash,seller,'delivered',(SELECT code FROM public.order_pickup_codes WHERE order_id=cash))->>'success'='true';
  ASSERT NOT EXISTS(SELECT FROM public.order_pickup_codes WHERE order_id=cash);
  ASSERT NOT public.manage_market_return(card,seller,'customer','requested','test',null);
  ASSERT public.manage_market_return(card,buyer,'customer','requested','test',null);
  ASSERT NOT public.manage_market_return(card,buyer,'customer','approved','test',null);
  ASSERT public.manage_market_return(card,seller,'seller','approved','test',null);
  ASSERT public.manage_market_return(card,buyer,'customer','return_shipped',null,null);
  ASSERT public.manage_market_return(card,seller,'seller','received',null,null);
  ASSERT public.manage_market_return(card,buyer,'customer','refunded',null,null);
  ASSERT (SELECT payment_status='refunded' FROM public.orders WHERE id=card);
  INSERT INTO public.admin_users(telegram_id) VALUES(shop::text);
  FOR n IN 1..5 LOOP ASSERT public.claim_factor_attempt(shop::text); END LOOP;
  ASSERT NOT public.claim_factor_attempt(shop::text);
  ASSERT NOT has_function_privilege('authenticated','public.suspend_store_from_telegram(uuid,text)','execute');
  ASSERT public.suspend_store_from_telegram(shop,'123')->>'changed'='true';
  ASSERT public.suspend_store_from_telegram(shop,'123')->>'changed'='false';
  RESET ROLE;
  ASSERT (SELECT count(*)=1 FROM public.audit_logs WHERE action='store_suspended_via_telegram' AND entity_id=shop::text);
END;
$$;
ROLLBACK;
