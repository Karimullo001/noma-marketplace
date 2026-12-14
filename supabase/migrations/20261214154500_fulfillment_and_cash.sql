CREATE OR REPLACE FUNCTION public.transition_order_status(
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
  v_seller UUID;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Buyurtma topilmadi.');
  END IF;

  SELECT seller_id INTO STRICT v_seller FROM public.stores WHERE id=v_order.store_id;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_actor_id AND NOT is_suspended
      AND (id=v_order.customer_id OR (id=v_seller AND role='seller'))) THEN
    RETURN jsonb_build_object('success',false,'message','Buyurtma egasi yoki sotuvchi talab qilinadi.');
  END IF;

  -- Receipt of goods never implies receipt of cash. Only the selling party can attest to it.
  IF p_new_status='cash_received' THEN
    IF p_actor_id<>v_seller OR p_actor_id=v_order.customer_id OR v_order.status<>'delivered'
        OR v_order.payment_method<>'cash_on_delivery' OR v_order.payment_status NOT IN ('unpaid','paid') THEN
      RETURN jsonb_build_object('success',false,'message','Naqd to‘lovni tasdiqlab bo‘lmadi.');
    END IF;
    IF v_order.payment_status='paid' THEN
      RETURN jsonb_build_object('success',true,'status','delivered','changed',false);
    END IF;
    UPDATE public.payment_records SET status='paid', amount=v_order.total_amount,
      metadata=metadata || jsonb_build_object('confirmed_by',p_actor_id,'confirmed_at',now())
      WHERE order_id=p_order_id AND provider='cash_on_delivery' AND status='unpaid';
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success',false,'message','Naqd to‘lov yozuvi topilmadi.');
    END IF;
    UPDATE public.orders SET payment_status='paid' WHERE id=p_order_id;
    INSERT INTO public.notifications(user_id,title,message,type,link)
      VALUES (v_order.customer_id,v_order.order_number,'Sotuvchi naqd to‘lovni tasdiqladi.','order','/xaridor/buyurtmalar');
    RETURN jsonb_build_object('success',true,'status','delivered','changed',true);
  END IF;

  IF p_actor_id<>v_seller AND (
       NOT ((p_new_status='cancelled' AND v_order.status IN ('pending','accepted','cancelled'))
         OR (p_new_status='delivered' AND v_order.status IN ('shipped','delivered')))
       OR p_delivery_fee IS NOT NULL OR p_estimated_time IS NOT NULL OR p_delivery_method IS NOT NULL
       OR p_courier_contact IS NOT NULL OR p_tracking_note IS NOT NULL) THEN
    RETURN jsonb_build_object('success',false,'message','Ushbu amal xaridorga ruxsat etilmagan.');
  END IF;

  IF p_delivery_fee NOT BETWEEN 0 AND 1000000 OR trunc(p_delivery_fee)<>p_delivery_fee OR
     (v_order.fulfillment_type='pickup' AND (p_new_status='shipped' OR coalesce(p_delivery_fee,0)<>0)) THEN
    RETURN jsonb_build_object('success',false,'message','Yetkazish usuli yoki narxi noto‘g‘ri.');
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

  IF v_order.fulfillment_type='delivery' THEN
    IF p_new_status='accepted' AND v_order.status='pending' AND p_delivery_fee IS NULL THEN
      RETURN jsonb_build_object('success',false,'message','Taksi haqini kiriting.');
    END IF;
    IF p_new_status='shipped' AND (v_order.payment_status<>'paid' OR length(trim(coalesce(p_tracking_note,'')))<3) THEN
      RETURN jsonb_build_object('success',false,'message','Avval to‘lovni tekshiring va taksi ma’lumotlarini kiriting.');
    END IF;
  END IF;
  IF v_order.status IN ('cancelled','rejected','delivered') THEN
    RETURN jsonb_build_object('success',false,'message','Yakunlangan buyurtmani o‘zgartirib bo‘lmaydi.');
  END IF;
  IF p_new_status='delivered' AND v_order.payment_method='card_on_delivery' AND v_order.payment_status<>'paid' THEN
    RETURN jsonb_build_object('success',false,'message','Avval karta o‘tkazmasini tasdiqlang.');
  END IF;

  IF v_order.fulfillment_type='pickup' AND v_order.status='ready' AND p_new_status='delivered' THEN
    IF v_order.requires_pickup_code AND EXISTS(SELECT FROM public.order_pickup_codes WHERE order_id=p_order_id) THEN
      RETURN jsonb_build_object('success',false,'message','Olib ketish kodini kiriting.');
    END IF;
    UPDATE public.orders SET status='delivered' WHERE id=p_order_id;
    UPDATE public.deliveries SET delivered_at=now(),tracking_note=coalesce(p_tracking_note,tracking_note)
      WHERE order_id=p_order_id;
    INSERT INTO public.notifications(user_id,title,message,type,link)
      VALUES(v_order.customer_id,v_order.order_number,'Buyurtma do‘konda topshirildi.','order','/xaridor/buyurtmalar');
    RETURN jsonb_build_object('success',true,'status','delivered','changed',true);
  END IF;

  v_result := public.apply_order_status_transition(
    p_order_id, p_actor_id, p_new_status, p_delivery_fee, p_estimated_time,
    p_delivery_method, p_courier_contact, p_tracking_note
  );
  IF v_result->>'success'='true' THEN
    UPDATE public.payment_records r SET amount=o.total_amount
      FROM public.orders o WHERE o.id=p_order_id AND r.order_id=o.id AND r.provider=o.payment_method
      AND r.status='unpaid' AND r.amount<>o.total_amount;
  END IF;
  RETURN v_result || jsonb_build_object('changed', v_result->>'success' = 'true');
END;
$$;

CREATE FUNCTION public.seller_fulfill_order(p_order_id uuid,p_actor_id uuid,p_new_status text,p_code text,
  p_delivery_fee numeric DEFAULT NULL,p_estimated_time text DEFAULT NULL,p_delivery_method text DEFAULT NULL,
  p_courier_contact text DEFAULT NULL,p_tracking_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o public.orders%rowtype; c public.order_pickup_codes%rowtype; r jsonb;
BEGIN
  SELECT a.* INTO o FROM public.orders a JOIN public.stores s ON a.store_id=s.id
    JOIN public.profiles p ON p.id=s.seller_id
    WHERE a.id=p_order_id AND p.id=p_actor_id AND p.role='seller' AND NOT p.is_suspended FOR UPDATE OF a;
  IF NOT FOUND THEN RETURN '{"success":false}'; END IF;
  IF o.status='ready' AND o.requires_pickup_code AND p_new_status='delivered' THEN
    IF o.payment_method='card_on_delivery' AND o.payment_status<>'paid' THEN
      RETURN '{"success":false,"message":"Avval to‘lovni tasdiqlang."}';
    END IF;
    SELECT * INTO c FROM public.order_pickup_codes WHERE order_id=o.id FOR UPDATE;
    IF NOT FOUND OR c.retry_at>now() THEN RETURN '{"success":false,"message":"Kod vaqtincha bloklangan."}'; END IF;
    IF c.code IS DISTINCT FROM p_code THEN
      UPDATE public.order_pickup_codes SET attempts=attempts+1,
        retry_at=CASE WHEN (attempts+1)%5=0 THEN now()+interval '15 minutes' END WHERE order_id=o.id;
      RETURN '{"success":false,"message":"Olib ketish kodi noto‘g‘ri."}';
    END IF;
    IF o.pickup_expires_at<=now() AND o.payment_status='unpaid' THEN RETURN '{"success":false,"message":"Band qilish vaqti tugagan."}'; END IF;
    DELETE FROM public.order_pickup_codes WHERE order_id=o.id;
  END IF;
  r:=public.transition_order_status(p_order_id,p_actor_id,p_new_status,p_delivery_fee,p_estimated_time,
    p_delivery_method,p_courier_contact,p_tracking_note);
  IF c.order_id IS NOT NULL AND r->>'success'<>'true' THEN RAISE EXCEPTION 'Handoff failed'; END IF;
  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public.seller_fulfill_order FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.seller_fulfill_order TO service_role;

CREATE FUNCTION public.expire_unpaid_pickups() RETURNS int LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o record; expired int:=0;
BEGIN
  FOR o IN SELECT a.id,s.seller_id FROM public.orders a JOIN public.stores s ON s.id=a.store_id
    WHERE a.status='ready' AND a.fulfillment_type='pickup' AND a.payment_status='unpaid'
      AND a.pickup_expires_at<=now() LIMIT 50 FOR UPDATE OF a SKIP LOCKED LOOP
    IF public.transition_order_status(o.id,o.seller_id,'cancelled')->>'success'='true' THEN expired:=expired+1; END IF;
  END LOOP;
  RETURN expired;
END;
$$;
REVOKE ALL ON FUNCTION public.expire_unpaid_pickups FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unpaid_pickups TO service_role;
