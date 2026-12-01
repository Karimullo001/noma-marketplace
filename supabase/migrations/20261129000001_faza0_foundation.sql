-- FAZA 0: Foundation tables, immutable audit_logs hash chain, outbox/jobs lease RPCs, and deny-by-default RLS

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. processed_updates (Telegram webhook idempotency)
CREATE TABLE IF NOT EXISTS public.processed_updates (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bot_type TEXT NOT NULL,
  update_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bot_type, update_id)
);

CREATE INDEX IF NOT EXISTS idx_processed_updates_created_at
  ON public.processed_updates (created_at);

ALTER TABLE public.processed_updates ENABLE ROW LEVEL SECURITY;

-- 2. notifications_outbox enhancements (deliver_after, locked_until, dedupe_key)
ALTER TABLE public.notifications_outbox
  ADD COLUMN IF NOT EXISTS deliver_after TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dedupe_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_outbox_dedupe_key
  ON public.notifications_outbox (dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_outbox_dispatch
  ON public.notifications_outbox (status, next_attempt_at, deliver_after, locked_until);

-- 3. jobs queue table
CREATE TABLE IF NOT EXISTS public.jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed', 'dead')),
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_jobs_dispatch
  ON public.jobs (status, run_at, locked_until);

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

-- 4. audit_logs immutability + prev_hash chain
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS prev_hash TEXT,
  ADD COLUMN IF NOT EXISTS row_hash TEXT;

CREATE OR REPLACE FUNCTION public.audit_logs_chain_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_prev_hash TEXT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('audit_log_chain'));

  SELECT row_hash INTO v_prev_hash
  FROM public.audit_logs
  ORDER BY created_at DESC, id DESC
  LIMIT 1;

  NEW.prev_hash := COALESCE(v_prev_hash, 'GENESIS');
  NEW.row_hash := encode(
    digest(
      COALESCE(NEW.prev_hash, '') || '|' ||
      COALESCE(NEW.actor_id::text, '') || '|' ||
      COALESCE(NEW.actor_email, '') || '|' ||
      COALESCE(NEW.action, '') || '|' ||
      COALESCE(NEW.entity_type, '') || '|' ||
      COALESCE(NEW.entity_id, '') || '|' ||
      COALESCE(NEW.details::text, '{}') || '|' ||
      COALESCE(NEW.created_at::text, NOW()::text),
      'sha256'
    ),
    'hex'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_chain_insert ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_chain_insert
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_logs_chain_before_insert();

CREATE OR REPLACE FUNCTION public.audit_logs_prevent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is immutable: UPDATE and DELETE are forbidden';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_logs_prevent_mutation();

-- 5. app_settings, feature_flags, admin_users, metrics_daily
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  is_encrypted BOOLEAN NOT NULL DEFAULT FALSE,
  key_version TEXT,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.feature_flags (
  key TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  rollout_pct INT NOT NULL DEFAULT 100 CHECK (rollout_pct >= 0 AND rollout_pct <= 100),
  description TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'payment_reviewer' CHECK (role IN ('superadmin', 'moderator', 'payment_reviewer')),
  totp_secret_encrypted TEXT,
  totp_key_version TEXT,
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  added_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.metrics_daily (
  metric_date DATE PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.metrics_daily ENABLE ROW LEVEL SECURITY;

-- 6. Outbox & Jobs atomic lease claim RPCs (FOR UPDATE SKIP LOCKED)
CREATE OR REPLACE FUNCTION public.claim_outbox_batch(
  p_limit INT DEFAULT 20,
  p_lease_seconds INT DEFAULT 60
)
RETURNS SETOF public.notifications_outbox
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT id
    FROM public.notifications_outbox
    WHERE status IN ('pending', 'failed')
      AND attempts < max_attempts
      AND next_attempt_at <= NOW()
      AND deliver_after <= NOW()
      AND (locked_until IS NULL OR locked_until < NOW())
    ORDER BY next_attempt_at ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.notifications_outbox o
  SET status = 'sending',
      locked_until = NOW() + make_interval(secs => p_lease_seconds),
      updated_at = NOW()
  FROM picked
  WHERE o.id = picked.id
  RETURNING o.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_jobs_batch(
  p_limit INT DEFAULT 10,
  p_lease_seconds INT DEFAULT 60
)
RETURNS SETOF public.jobs
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT id
    FROM public.jobs
    WHERE status IN ('pending', 'failed')
      AND attempts < max_attempts
      AND run_at <= NOW()
      AND (locked_until IS NULL OR locked_until < NOW())
    ORDER BY run_at ASC
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.jobs j
  SET status = 'processing',
      locked_until = NOW() + make_interval(secs => p_lease_seconds),
      updated_at = NOW()
  FROM picked
  WHERE j.id = picked.id
  RETURNING j.*;
END;
$$;

-- 7. Advisory lock helpers for cron concurrency protection
CREATE OR REPLACE FUNCTION public.try_cron_lock(p_lock_name TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN pg_try_advisory_lock(hashtext(p_lock_name));
END;
$$;

CREATE OR REPLACE FUNCTION public.release_cron_lock(p_lock_name TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN pg_advisory_unlock(hashtext(p_lock_name));
END;
$$;

-- 8. Tighten anon access on sensitive tables (deny-by-default for anon)
REVOKE ALL ON public.profiles FROM anon;
REVOKE ALL ON public.orders FROM anon;
REVOKE ALL ON public.order_items FROM anon;
REVOKE ALL ON public.deliveries FROM anon;
REVOKE ALL ON public.addresses FROM anon;
REVOKE ALL ON public.payment_records FROM anon;
REVOKE ALL ON public.carts FROM anon;
REVOKE ALL ON public.cart_items FROM anon;
REVOKE ALL ON public.notifications FROM anon;
REVOKE ALL ON public.audit_logs FROM anon;
REVOKE ALL ON public.auth_rate_limits FROM anon;
REVOKE ALL ON public.telegram_link_codes FROM anon;
REVOKE ALL ON public.seller_applications FROM anon;
REVOKE ALL ON public.seller_invitation_codes FROM anon;
REVOKE ALL ON public.notifications_outbox FROM anon, authenticated;
REVOKE ALL ON public.processed_updates FROM anon, authenticated;
REVOKE ALL ON public.jobs FROM anon, authenticated;
REVOKE ALL ON public.app_settings FROM anon, authenticated;
REVOKE ALL ON public.feature_flags FROM anon, authenticated;
REVOKE ALL ON public.admin_users FROM anon, authenticated;
REVOKE ALL ON public.metrics_daily FROM anon, authenticated;
