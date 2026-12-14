BEGIN;
DO $$
DECLARE
  reporter uuid := gen_random_uuid();
  reviewer uuid := gen_random_uuid();
  ticket uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email,raw_user_meta_data)
    SELECT id,id::text||'@example.invalid','{}' FROM unnest(ARRAY[reporter,reviewer]) id;
  UPDATE public.profiles SET role='admin' WHERE id=reviewer;
  ASSERT NOT has_table_privilege('authenticated','public.admin_complaint_queue','SELECT');
  ASSERT NOT has_function_privilege('anon','public.decide_complaint(uuid,uuid,text,text)','EXECUTE');
  SET LOCAL ROLE service_role;
  INSERT INTO public.audit_logs(id,actor_id,action,entity_type,details)
    VALUES(ticket,reporter,'complaint_filed','complaint','{"status":"pending","subject":"Test"}');
  ASSERT NOT public.decide_complaint(ticket,reporter,'investigating',NULL);
  ASSERT public.decide_complaint(ticket,reviewer,'investigating','Test note');
  ASSERT public.decide_complaint(ticket,reviewer,'resolved',NULL);
  ASSERT NOT public.decide_complaint(ticket,reviewer,'investigating',NULL);
  ASSERT public.decide_complaint(ticket,reviewer,'resolved',NULL);
  ASSERT (SELECT count(*)=2 FROM public.audit_logs WHERE entity_id=ticket::text AND action='complaint_decided');
  ASSERT (SELECT details->>'status'='pending' FROM public.audit_logs WHERE id=ticket);
  ASSERT (SELECT resolved AND details->>'admin_notes'='Test note' AND details->>'subject'='Test'
    FROM public.admin_complaint_queue WHERE id=ticket);
END;
$$;
ROLLBACK;
