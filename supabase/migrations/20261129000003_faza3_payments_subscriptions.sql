-- FAZA 3: Payment Bot, Receipts, Immutable Payments Ledger, Subscriptions Core & Support Tickets

CREATE TABLE IF NOT EXISTS public.payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT NOT NULL UNIQUE,
  telegram_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'seller')),
  store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ai_plan', 'seller_plan', 'boost', 'look_pack')),
  plan TEXT NOT NULL,
  amount_uzs INT NOT NULL CHECK (amount_uzs > 0),
  amount_confirmed_total INT NOT NULL DEFAULT 0,
  overpaid_uzs INT NOT NULL DEFAULT 0,
  reference_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'submitted', 'late_submitted', 'approved', 'rejected', 'expired', 'superseded', 'revoked', 'refunded')
  ),
  attempts INT NOT NULL DEFAULT 0,
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  reject_reason TEXT,
  origin_bot TEXT,
  origin_chat_id TEXT,
  origin_message_id BIGINT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_requests_tg_status ON public.payment_requests (telegram_id, status);
ALTER TABLE public.payment_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_requests FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.payment_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.payment_requests(id) ON DELETE CASCADE,
  telegram_file_id TEXT NOT NULL,
  storage_path TEXT,
  sha256 TEXT,
  phash TEXT,
  media_group_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_receipts_sha256 ON public.payment_receipts (sha256) WHERE sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payment_receipts_media_group ON public.payment_receipts (media_group_id) WHERE media_group_id IS NOT NULL;
ALTER TABLE public.payment_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_receipts FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.payment_requests(id) ON DELETE RESTRICT,
  amount_uzs INT NOT NULL,
  method TEXT NOT NULL DEFAULT 'manual',
  type TEXT NOT NULL DEFAULT 'payment' CHECK (type IN ('payment', 'reversal', 'refund')),
  confirmed_by TEXT NOT NULL,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  idempotency_key TEXT NOT NULL UNIQUE,
  ref_payment_id UUID REFERENCES public.payments(id)
);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payments FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.payments_prevent_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'payments ledger is immutable: use reversal/refund row';
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_immutable ON public.payments;
CREATE TRIGGER trg_payments_immutable
  BEFORE UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.payments_prevent_mutation();

CREATE TABLE IF NOT EXISTS public.payment_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id UUID NOT NULL REFERENCES public.payment_requests(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  event_type TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_events FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type TEXT NOT NULL CHECK (owner_type IN ('user', 'store')),
  owner_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ai_plan', 'seller_plan')),
  plan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'grace', 'expired', 'cancelled')),
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  grace_until TIMESTAMPTZ,
  pending_plan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_type, owner_id, kind)
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_period_end ON public.subscriptions (status, period_end);
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subscriptions FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('payment', 'order', 'return', 'seller_report', 'other')),
  ref_type TEXT,
  ref_id TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'waiting_user', 'resolved', 'escalated')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_tickets FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  sender TEXT NOT NULL,
  text TEXT NOT NULL,
  attachments JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_messages FROM anon, authenticated;

-- Atomic single-transaction approval RPC
CREATE OR REPLACE FUNCTION public.approve_payment_request(
  p_request_id UUID,
  p_admin_tg_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_req RECORD;
  v_owner_type TEXT;
  v_owner_id TEXT;
  v_sub RECORD;
  v_now TIMESTAMPTZ := NOW();
  v_period_start TIMESTAMPTZ;
  v_period_end TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_req
  FROM public.payment_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Ariza topilmadi');
  END IF;

  IF v_req.status NOT IN ('submitted', 'late_submitted') THEN
    RETURN jsonb_build_object('success', false, 'already_decided', true, 'decided_by', v_req.decided_by, 'decided_at', v_req.decided_at);
  END IF;

  UPDATE public.payment_requests
  SET status = 'approved',
      decided_by = p_admin_tg_id,
      decided_at = v_now,
      amount_confirmed_total = v_req.amount_uzs,
      updated_at = v_now
  WHERE id = p_request_id;

  INSERT INTO public.payments (request_id, amount_uzs, method, type, confirmed_by, confirmed_at, idempotency_key)
  VALUES (p_request_id, v_req.amount_uzs, 'manual', 'payment', p_admin_tg_id, v_now, 'req:' || p_request_id::text)
  ON CONFLICT (idempotency_key) DO NOTHING;

  IF v_req.kind IN ('ai_plan', 'seller_plan') THEN
    v_owner_type := CASE WHEN v_req.kind = 'seller_plan' THEN 'store' ELSE 'user' END;
    v_owner_id := CASE WHEN v_req.kind = 'seller_plan' THEN COALESCE(v_req.store_id::text, v_req.telegram_id) ELSE v_req.telegram_id END;

    SELECT * INTO v_sub
    FROM public.subscriptions
    WHERE owner_type = v_owner_type AND owner_id = v_owner_id AND kind = v_req.kind
    FOR UPDATE;

    IF FOUND AND v_sub.status = 'active' AND v_sub.period_end > v_now AND v_sub.plan = v_req.plan THEN
      v_period_start := v_sub.period_start;
      v_period_end := v_sub.period_end + INTERVAL '30 days';
    ELSE
      v_period_start := v_now;
      v_period_end := v_now + INTERVAL '30 days';
    END IF;

    INSERT INTO public.subscriptions (owner_type, owner_id, kind, plan, status, period_start, period_end, grace_until, updated_at)
    VALUES (v_owner_type, v_owner_id, v_req.kind, v_req.plan, 'active', v_period_start, v_period_end, NULL, v_now)
    ON CONFLICT (owner_type, owner_id, kind) DO UPDATE
    SET plan = EXCLUDED.plan,
        status = 'active',
        period_start = EXCLUDED.period_start,
        period_end = EXCLUDED.period_end,
        grace_until = NULL,
        pending_plan = NULL,
        updated_at = v_now;
  END IF;

  INSERT INTO public.payment_events (request_id, actor, event_type, details)
  VALUES (p_request_id, p_admin_tg_id, 'approved', jsonb_build_object('plan', v_req.plan, 'amount_uzs', v_req.amount_uzs));

  INSERT INTO public.notifications_outbox (bot_type, chat_id, payload, dedupe_key)
  VALUES (
    'payment',
    v_req.telegram_id,
    jsonb_build_object(
      'text',
      format('✅ <b>To''lov tasdiqlandi!</b>\nTarif: <b>%s</b>\nFaol: <b>%s</b> gacha', v_req.plan, to_char(COALESCE(v_period_end, v_now + INTERVAL '30 days') AT TIME ZONE 'Asia/Tashkent', 'YYYY-MM-DD HH24:MI'))
    ),
    'pay_approved:' || p_request_id::text
  )
  ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;

  RETURN jsonb_build_object('success', true, 'period_end', v_period_end);
END;
$$;
