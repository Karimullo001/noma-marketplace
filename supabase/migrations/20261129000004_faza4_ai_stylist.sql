-- FAZA 4: AI Stylist balances, atomic consume_look/refund_look RPCs, look_usage, look_history, ai_feedback, specialist_coupons

CREATE TABLE IF NOT EXISTS public.ai_look_balances (
  telegram_id TEXT PRIMARY KEY,
  trial_remaining INT NOT NULL DEFAULT 3 CHECK (trial_remaining >= 0),
  monthly_used INT NOT NULL DEFAULT 0 CHECK (monthly_used >= 0),
  monthly_period_end TIMESTAMPTZ,
  daily_used INT NOT NULL DEFAULT 0 CHECK (daily_used >= 0),
  daily_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Tashkent')::date,
  pack_remaining INT NOT NULL DEFAULT 0 CHECK (pack_remaining >= 0),
  pack_expires_at TIMESTAMPTZ,
  phone_hash TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ai_look_balances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_look_balances FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.look_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id TEXT NOT NULL,
  balance_type TEXT NOT NULL CHECK (balance_type IN ('trial', 'monthly', 'pack', 'fallback')),
  plan TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  cost_uzs INT NOT NULL DEFAULT 0,
  is_fallback BOOLEAN NOT NULL DEFAULT FALSE,
  refunded BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_look_usage_tg ON public.look_usage (telegram_id, created_at DESC);
ALTER TABLE public.look_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.look_usage FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.look_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.look_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.look_history FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.ai_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  look_id UUID REFERENCES public.look_history(id) ON DELETE CASCADE,
  telegram_id TEXT NOT NULL,
  rating TEXT CHECK (rating IN ('up', 'down')),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ai_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_feedback FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.specialist_coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id TEXT NOT NULL,
  discount_pct INT NOT NULL DEFAULT 15,
  max_uzs INT NOT NULL DEFAULT 40000,
  min_order_uzs INT NOT NULL DEFAULT 150000,
  used_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'used', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.specialist_coupons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.specialist_coupons FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_look(
  p_telegram_id TEXT,
  p_plan TEXT,
  p_monthly_limit INT,
  p_daily_cap INT,
  p_model TEXT DEFAULT 'gpt-4o-mini'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_bal RECORD;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Tashkent')::date;
  v_daily INT;
  v_chosen TEXT;
  v_usage_id UUID;
BEGIN
  INSERT INTO public.ai_look_balances (telegram_id)
  VALUES (p_telegram_id)
  ON CONFLICT (telegram_id) DO NOTHING;

  SELECT * INTO v_bal
  FROM public.ai_look_balances
  WHERE telegram_id = p_telegram_id
  FOR UPDATE;

  v_daily := CASE WHEN v_bal.daily_date = v_today THEN v_bal.daily_used ELSE 0 END;

  -- 1. Trial balance first
  IF v_bal.trial_remaining > 0 THEN
    UPDATE public.ai_look_balances
    SET trial_remaining = trial_remaining - 1, updated_at = NOW()
    WHERE telegram_id = p_telegram_id;
    v_chosen := 'trial';

  -- 2. Active plan monthly limit (respecting daily cap)
  ELSIF p_monthly_limit > 0 AND v_bal.monthly_used < p_monthly_limit THEN
    IF v_daily >= p_daily_cap THEN
      -- Do NOT consume paid pack when daily cap is reached
      RETURN jsonb_build_object('success', false, 'reason', 'daily_cap_reached');
    END IF;

    UPDATE public.ai_look_balances
    SET monthly_used = monthly_used + 1,
        daily_used = v_daily + 1,
        daily_date = v_today,
        updated_at = NOW()
    WHERE telegram_id = p_telegram_id;
    v_chosen := 'monthly';

  -- 3. Purchased look pack (non-expired)
  ELSIF v_bal.pack_remaining > 0 AND (v_bal.pack_expires_at IS NULL OR v_bal.pack_expires_at > NOW()) THEN
    UPDATE public.ai_look_balances
    SET pack_remaining = pack_remaining - 1, updated_at = NOW()
    WHERE telegram_id = p_telegram_id;
    v_chosen := 'pack';

  ELSE
    RETURN jsonb_build_object('success', false, 'reason', 'limit_exhausted');
  END IF;

  INSERT INTO public.look_usage (telegram_id, balance_type, plan, model)
  VALUES (p_telegram_id, v_chosen, p_plan, p_model)
  RETURNING id INTO v_usage_id;

  RETURN jsonb_build_object('success', true, 'usage_id', v_usage_id, 'balance_type', v_chosen);
END;
$$;

CREATE OR REPLACE FUNCTION public.refund_look(p_usage_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_usage RECORD;
BEGIN
  SELECT * INTO v_usage
  FROM public.look_usage
  WHERE id = p_usage_id AND refunded = FALSE
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF v_usage.balance_type = 'trial' THEN
    UPDATE public.ai_look_balances SET trial_remaining = trial_remaining + 1 WHERE telegram_id = v_usage.telegram_id;
  ELSIF v_usage.balance_type = 'monthly' THEN
    UPDATE public.ai_look_balances
    SET monthly_used = GREATEST(0, monthly_used - 1),
        daily_used = GREATEST(0, daily_used - 1)
    WHERE telegram_id = v_usage.telegram_id;
  ELSIF v_usage.balance_type = 'pack' THEN
    UPDATE public.ai_look_balances SET pack_remaining = pack_remaining + 1 WHERE telegram_id = v_usage.telegram_id;
  END IF;

  UPDATE public.look_usage SET refunded = TRUE, is_fallback = TRUE WHERE id = p_usage_id;
  RETURN TRUE;
END;
$$;
