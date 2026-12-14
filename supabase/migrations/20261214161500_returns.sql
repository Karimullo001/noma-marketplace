GRANT SELECT,INSERT,UPDATE ON public.return_requests TO service_role;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('return-evidence','return-evidence',false,4194304,ARRAY['image/jpeg','image/png']) ON CONFLICT(id) DO NOTHING;
CREATE FUNCTION public.manage_market_return(p_order uuid,p_actor uuid,p_role text,p_action text,p_note text,p_photo text)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o public.orders%rowtype; r public.return_requests%rowtype; owner_id uuid; recipient uuid; result jsonb;
BEGIN
 SELECT * INTO o FROM public.orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR o.status<>'delivered' OR NOT EXISTS(SELECT FROM public.profiles WHERE id=p_actor AND NOT is_suspended AND (p_role='customer' OR role=p_role)) THEN RETURN false; END IF;
 SELECT seller_id INTO STRICT owner_id FROM public.stores WHERE id=o.store_id;
 IF (p_role='customer' AND p_actor<>o.customer_id) OR (p_role='seller' AND p_actor<>owner_id)
   OR p_role IS NULL OR p_role NOT IN ('customer','seller','admin') THEN RETURN false; END IF;
 SELECT * INTO r FROM public.return_requests WHERE order_id=p_order ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
 IF p_action='requested' AND p_role='customer' THEN
   IF r.id IS NOT NULL OR length(trim(coalesce(p_note,'')))<3 THEN RETURN false; END IF;
   INSERT INTO public.return_requests(order_id,reason,type,comment,photos,status)
     VALUES(p_order,'other','return',p_note,CASE WHEN p_photo IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(p_photo) END,
     CASE WHEN coalesce(o.delivered_at,o.updated_at)<now()-interval '3 days' THEN 'escalated' ELSE 'requested' END)
     RETURNING * INTO r;
   UPDATE public.orders SET has_open_return=true WHERE id=o.id;
   INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id) VALUES(p_actor,'return_requested','return_request',r.id::text);
 ELSE
   IF r.id IS NULL OR NOT (
    (p_role='customer' AND p_action='escalated' AND r.status IN ('requested','rejected')) OR
    (p_role='seller' AND r.status='requested' AND p_action IN ('approved','rejected')) OR
    (p_role='admin' AND r.status='escalated' AND p_action IN ('approved','rejected')) OR
    (p_role='customer' AND r.status='approved' AND p_action='return_shipped') OR
    (p_role='seller' AND r.status='return_shipped' AND p_action='received') OR
    (p_role='customer' AND r.status IN ('received','approved') AND p_action='refunded' AND o.payment_status='paid')
   ) THEN RETURN false; END IF;
   result:=public.transition_return(r.id,p_actor,p_action,p_note);
   IF result->>'success' IS DISTINCT FROM 'true' THEN RETURN false; END IF;
   IF p_action='refunded' THEN
     UPDATE public.orders SET payment_status='refunded' WHERE id=o.id;
     UPDATE public.payment_records SET status='refunded' WHERE order_id=o.id AND status='paid';
   END IF;
   IF p_action IN ('rejected','refunded') THEN
     UPDATE public.reviews SET status='visible' WHERE order_id=o.id AND status='hidden_due_to_return';
   END IF;
 END IF;
 recipient:=CASE WHEN p_actor=o.customer_id THEN owner_id ELSE o.customer_id END;
 INSERT INTO public.notifications(user_id,title,message,type,link)
 VALUES(recipient,o.order_number,'Qaytarish arizasi yangilandi.','order',CASE WHEN recipient=owner_id THEN '/sotuvchi/qaytarish' ELSE '/xaridor/qaytarish?order='||o.id END);
 INSERT INTO public.notifications_outbox(bot_type,chat_id,payload,dedupe_key)
 SELECT CASE WHEN id=owner_id THEN 'seller' ELSE 'customer' END,telegram_chat_id,
   jsonb_build_object('text','Qaytarish arizasi yangilandi. Buyurtma '||o.order_number||'. Qaytarish bo‘limini oching.'),
   'return:'||r.id||':'||p_action||':'||p_role FROM public.profiles WHERE id=recipient AND telegram_chat_id IS NOT NULL AND NOT is_suspended
 ON CONFLICT DO NOTHING;
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.manage_market_return FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_market_return TO service_role;
