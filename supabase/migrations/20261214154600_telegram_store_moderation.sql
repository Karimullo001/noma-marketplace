-- A failed audit insert must also roll back the moderation decision.
CREATE FUNCTION public.suspend_store_from_telegram(p_store_id uuid, p_admin_chat_id text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE decision jsonb;
BEGIN
  IF nullif(trim(p_admin_chat_id),'') IS NULL THEN RAISE EXCEPTION 'Missing administrator'; END IF;
  decision := public.moderate_marketplace_store(p_store_id,'suspended',NULL,NULL);
  IF decision->>'changed'='true' THEN
    INSERT INTO public.audit_logs(actor_email,action,entity_type,entity_id,details)
      VALUES ('telegram_admin','store_suspended_via_telegram','store',p_store_id::text,
        jsonb_build_object('store_name',decision->>'name','admin_chat_id',p_admin_chat_id));
  END IF;
  RETURN decision;
END;
$$;
REVOKE ALL ON FUNCTION public.suspend_store_from_telegram(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.suspend_store_from_telegram(uuid,text) TO service_role;
