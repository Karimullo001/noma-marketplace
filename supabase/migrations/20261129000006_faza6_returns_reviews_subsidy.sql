-- FAZA 6: Returns & Exchanges, Reviews Protection, Seller Credits & Settlements

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS is_hygiene BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.return_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  reason TEXT NOT NULL CHECK (reason IN ('size', 'not_as_described', 'wrong_item', 'damaged', 'late', 'other')),
  type TEXT NOT NULL DEFAULT 'return' CHECK (type IN ('return', 'exchange')),
  comment TEXT,
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (
    status IN ('requested', 'seller_review', 'approved', 'return_shipped', 'received', 'refunded', 'exchanged', 'rejected', 'escalated', 'admin_decision')
  ),
  seller_reply TEXT,
  admin_decision TEXT,
  seller_reply_deadline_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '48 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.return_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.return_requests FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.transition_return(
  p_return_id UUID,
  p_actor_id UUID,
  p_to_status TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_cur TEXT;
  v_order_id UUID;
  v_allowed BOOLEAN := FALSE;
BEGIN
  SELECT status, order_id INTO v_cur, v_order_id
  FROM public.return_requests
  WHERE id = p_return_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Qaytarish arizasi topilmadi');
  END IF;

  v_allowed := CASE v_cur
    WHEN 'requested' THEN p_to_status IN ('seller_review', 'approved', 'rejected', 'escalated')
    WHEN 'seller_review' THEN p_to_status IN ('approved', 'rejected', 'escalated')
    WHEN 'approved' THEN p_to_status IN ('return_shipped', 'refunded', 'exchanged')
    WHEN 'return_shipped' THEN p_to_status IN ('received')
    WHEN 'received' THEN p_to_status IN ('refunded', 'exchanged')
    WHEN 'rejected' THEN p_to_status IN ('escalated')
    WHEN 'escalated' THEN p_to_status IN ('admin_decision', 'approved', 'rejected', 'refunded')
    ELSE FALSE
  END;

  IF NOT v_allowed THEN
    RETURN jsonb_build_object('success', false, 'message', format('Qaytarish holati o''tishi ruxsat etilmagan: %s -> %s', v_cur, p_to_status));
  END IF;

  UPDATE public.return_requests
  SET status = p_to_status,
      seller_reply = CASE WHEN p_to_status IN ('approved', 'rejected') AND p_note IS NOT NULL THEN p_note ELSE seller_reply END,
      admin_decision = CASE WHEN p_to_status = 'admin_decision' AND p_note IS NOT NULL THEN p_note ELSE admin_decision END,
      updated_at = NOW()
  WHERE id = p_return_id;

  -- Hide review while return is open
  IF p_to_status IN ('requested', 'seller_review', 'approved', 'escalated') THEN
    UPDATE public.orders SET has_open_return = TRUE WHERE id = v_order_id;
    UPDATE public.reviews SET status = 'hidden_due_to_return' WHERE order_id = v_order_id AND status = 'visible';
  ELSIF p_to_status IN ('refunded', 'exchanged', 'rejected') THEN
    UPDATE public.orders SET has_open_return = FALSE WHERE id = v_order_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (p_actor_id, 'return_transition', 'return_request', p_return_id::text, jsonb_build_object('from', v_cur, 'to', p_to_status));

  RETURN jsonb_build_object('success', true, 'from', v_cur, 'to', p_to_status);
END;
$$;

ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden_due_to_return', 'deleted')),
  ADD COLUMN IF NOT EXISTS seller_reply TEXT,
  ADD COLUMN IF NOT EXISTS seller_replied_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_reason TEXT,
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.seller_credits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  amount_uzs INT NOT NULL CHECK (amount_uzs >= 0),
  status TEXT NOT NULL DEFAULT 'pending_window' CHECK (
    status IN ('pending_window', 'accrued', 'applied_to_subscription', 'settled', 'voided')
  ),
  accrued_at TIMESTAMPTZ,
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id)
);

ALTER TABLE public.seller_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_credits FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.seller_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  amount_uzs INT NOT NULL CHECK (amount_uzs > 0),
  settled_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.seller_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_settlements FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.accrue_eligible_seller_credits()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_count INT := 0;
BEGIN
  WITH updated AS (
    UPDATE public.seller_credits sc
    SET status = 'accrued',
        accrued_at = NOW()
    FROM public.orders o
    WHERE sc.order_id = o.id
      AND sc.status = 'pending_window'
      AND o.order_status = 'completed'
      AND o.has_open_return = FALSE
    RETURNING sc.id
  )
  SELECT COUNT(*) INTO v_count FROM updated;
  RETURN v_count;
END;
$$;
