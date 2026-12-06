-- Manual second-stage change. Do not run before the compatible server code
-- is active and its buyer, seller, checkout and Realtime paths pass on staging.
BEGIN;

DO $payout$
DECLARE
  hidden CONSTANT text[] := ARRAY['card_encrypted','card_hash','card_key_version'];
  allowed text;
  published text;
  previous_cols name[];
  previous_filter text;
  store_oid oid := 'public.stores'::regclass;
  publication_oid oid;
  client_role text;
  hidden_column text;
BEGIN
  SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum)
    INTO allowed
    FROM pg_catalog.pg_attribute
   WHERE attrelid = store_oid AND attnum > 0 AND NOT attisdropped
     AND NOT (attname::text = ANY(hidden));

  IF allowed IS NULL OR (
    SELECT count(*) FROM pg_catalog.pg_attribute
     WHERE attrelid = store_oid AND attnum > 0 AND NOT attisdropped
       AND attname::text = ANY(hidden)
  ) <> cardinality(hidden) THEN
    RAISE EXCEPTION 'Unexpected NOMA stores schema; abort payout permission change';
  END IF;

  REVOKE SELECT ON public.stores FROM PUBLIC, anon, authenticated;
  REVOKE SELECT (card_encrypted, card_hash, card_key_version) ON public.stores FROM PUBLIC, anon, authenticated;
  EXECUTE format('GRANT SELECT (%s) ON public.stores TO anon, authenticated', allowed);
  GRANT SELECT (card_encrypted, card_hash, card_key_version) ON public.stores TO service_role;

  -- Abort rather than assume there are no inherited grants.
  FOREACH client_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    FOREACH hidden_column IN ARRAY hidden LOOP
      IF pg_catalog.has_column_privilege(client_role, store_oid, hidden_column, 'SELECT') THEN
        RAISE EXCEPTION 'An inherited grant still exposes a protected stores column to %', client_role;
      END IF;
    END LOOP;
  END LOOP;

  SELECT attnames, rowfilter INTO previous_cols, previous_filter
    FROM pg_catalog.pg_publication_tables
   WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'stores';

  IF FOUND THEN
    SELECT oid INTO publication_oid FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime';
    IF previous_cols IS NULL OR previous_filter IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_publication_rel WHERE prpubid = publication_oid AND prrelid = store_oid
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_class WHERE oid = store_oid AND relreplident = 'f'
    ) THEN
      RAISE EXCEPTION 'Review customized stores Realtime publication or replica identity before applying';
    END IF;

    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO published
      FROM pg_catalog.pg_attribute
     WHERE attrelid = store_oid AND attnum > 0 AND NOT attisdropped
       AND attname = ANY(previous_cols) AND NOT (attname::text = ANY(hidden));
    IF published IS NULL THEN
      RAISE EXCEPTION 'No safe columns remain in the stores publication';
    END IF;
    ALTER PUBLICATION supabase_realtime DROP TABLE public.stores;
    EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.stores (%s)', published);
  END IF;
END
$payout$;

COMMIT;
