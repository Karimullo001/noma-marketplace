DO $$
DECLARE client text;
BEGIN
  FOREACH client IN ARRAY ARRAY['anon','authenticated'] LOOP
    ASSERT NOT has_column_privilege(client,'public.stores','card_encrypted','SELECT');
    ASSERT NOT has_column_privilege(client,'public.stores','card_hash','SELECT');
    ASSERT NOT has_column_privilege(client,'public.stores','card_key_version','SELECT');
    ASSERT has_column_privilege(client,'public.stores','name','SELECT');
  END LOOP;
  ASSERT has_column_privilege('service_role','public.stores','card_encrypted','SELECT');
END;
$$;
