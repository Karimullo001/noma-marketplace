-- Preserve each original complaint and append admin decisions to the immutable journal.
CREATE INDEX IF NOT EXISTS complaint_decisions_by_ticket ON public.audit_logs(entity_id, created_at DESC, id DESC)
  WHERE action = 'complaint_decided';

CREATE VIEW public.admin_complaint_queue WITH (security_invoker = true) AS
SELECT f.id, f.actor_id, f.created_at, f.details || coalesce(d.details, '{}'::jsonb) AS details,
       coalesce(d.details->>'status', f.details->>'status', 'pending') = 'resolved' AS resolved
FROM public.audit_logs f LEFT JOIN LATERAL (
  SELECT details FROM public.audit_logs
  WHERE action = 'complaint_decided' AND entity_id = f.id::text
  ORDER BY created_at DESC, id DESC LIMIT 1
) d ON TRUE
WHERE f.action = 'complaint_filed';

REVOKE ALL ON public.admin_complaint_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_complaint_queue TO service_role;

CREATE FUNCTION public.decide_complaint(p_id uuid, p_actor uuid, p_status text, p_notes text)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  latest jsonb;
  actor_mail text;
  decision jsonb;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('pending','investigating','resolved') OR length(p_notes)>3000 THEN
    RETURN false;
  END IF;
  SELECT email INTO actor_mail FROM public.profiles WHERE id=p_actor AND role='admin' AND NOT is_suspended;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_id::text, 1));
  SELECT details INTO latest FROM public.admin_complaint_queue WHERE id=p_id;
  IF NOT FOUND OR (latest->>'status'='resolved' AND p_status<>'resolved') THEN RETURN false; END IF;
  decision := jsonb_build_object('status',p_status,'admin_notes',coalesce(p_notes,latest->>'admin_notes',''));
  IF latest @> decision THEN RETURN true; END IF;
  INSERT INTO public.audit_logs(actor_id,actor_email,action,entity_type,entity_id,details,created_at)
    VALUES (p_actor,actor_mail,'complaint_decided','complaint',p_id::text,decision,
            timezone('Asia/Tashkent',clock_timestamp()));
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.decide_complaint(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decide_complaint(uuid,uuid,text,text) TO service_role;

-- The payment review queue accepts both on-time and late receipts.
CREATE OR REPLACE FUNCTION public.reject_ai_stylist_payment(p_request_id uuid, p_admin_id text, p_reason text)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.payment_requests SET status = 'rejected', decided_by = p_admin_id,
    decided_at = now(), updated_at = now(), reject_reason = p_reason
  WHERE id = p_request_id AND buyer_user_id IS NOT NULL AND status IN ('submitted','late_submitted');
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.payment_events (request_id, actor, event_type, details)
    VALUES (p_request_id, p_admin_id, 'rejected', jsonb_build_object('reason',p_reason));
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reject_ai_stylist_payment(uuid,text,text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_ai_stylist_payment(uuid,text,text) TO service_role;
