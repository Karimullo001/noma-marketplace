-- FAZA 5: Store verification, product moderation, seller plans, fair ranking, waitlist & funnel events

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected', 'suspended')),
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS storefront_photo_url TEXT,
  ADD COLUMN IF NOT EXISTS is_founding_store BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS avg_rating NUMERIC(3,2) NOT NULL DEFAULT 5.00,
  ADD COLUMN IF NOT EXISTS fulfillment_rate NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  ADD COLUMN IF NOT EXISTS completed_orders_count INT NOT NULL DEFAULT 0;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS moderation_reason TEXT,
  ADD COLUMN IF NOT EXISTS report_count INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS hidden_due_to_reports BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.product_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  reporter_telegram_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('fake', 'wrong_photo', 'prohibited', 'other')),
  comment TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (product_id, reporter_telegram_id)
);

ALTER TABLE public.product_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_reports FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.top_slot_waitlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  region TEXT NOT NULL DEFAULT 'Namangan',
  notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (store_id, region)
);

ALTER TABLE public.top_slot_waitlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.top_slot_waitlist FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.funnel_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
  viewer_key TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('impression', 'click', 'detail', 'cart', 'order', 'completed')),
  source TEXT NOT NULL DEFAULT 'organic' CHECK (source IN ('organic', 'subscription', 'boost', 'ai_look')),
  event_day DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Tashkent')::date,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_funnel_dedupe
  ON public.funnel_events (store_id, COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid), viewer_key, stage, event_day);

ALTER TABLE public.funnel_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.funnel_events FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.visibility_guarantees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  subscription_id UUID NOT NULL,
  impressions_count INT NOT NULL DEFAULT 0,
  extended_once BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (subscription_id)
);

ALTER TABLE public.visibility_guarantees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visibility_guarantees FROM anon, authenticated;
