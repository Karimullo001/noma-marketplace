ALTER TABLE public.admin_users ADD COLUMN last_factor_step bigint NOT NULL DEFAULT 0,
 ADD COLUMN factor_attempts int NOT NULL DEFAULT 0, ADD COLUMN factor_window timestamptz DEFAULT now(),
 ADD COLUMN verified_until timestamptz;
REVOKE ALL ON public.admin_users FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.admin_users TO service_role;
CREATE FUNCTION public.claim_factor_attempt(p_id text) RETURNS boolean
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  UPDATE public.admin_users SET
    factor_attempts=CASE WHEN factor_window<=now()-interval '15 minutes' THEN 1 ELSE factor_attempts+1 END,
    factor_window=CASE WHEN factor_window<=now()-interval '15 minutes' THEN now() ELSE factor_window END
    WHERE telegram_id=p_id AND is_active AND (factor_attempts<5 OR factor_window<=now()-interval '15 minutes');
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_factor_attempt FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_factor_attempt TO service_role;
