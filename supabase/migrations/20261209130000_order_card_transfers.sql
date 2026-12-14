BEGIN;

-- Store creation goes through the seller API, which validates and encrypts the card.
CREATE POLICY "Create stores through verified onboarding" ON public.stores
  AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);

-- Freeze the recipient for each checkout even if the seller later changes cards.
CREATE TABLE public.order_transfer_destinations (
  order_id uuid PRIMARY KEY REFERENCES public.orders ON DELETE CASCADE,
  card_encrypted text NOT NULL,
  card_key_version text NOT NULL,
  recipient_key text NOT NULL
);
ALTER TABLE public.order_transfer_destinations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_transfer_destinations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.order_transfer_destinations TO service_role;

CREATE FUNCTION public.capture_transfer_destination() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO public.order_transfer_destinations
    SELECT NEW.id, card_encrypted, card_key_version, coalesce(card_hash, NEW.store_id::text) FROM public.stores
    WHERE id = NEW.store_id AND card_encrypted IS NOT NULL AND card_key_version IS NOT NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER capture_order_card AFTER INSERT ON public.orders FOR EACH ROW
  WHEN (NEW.payment_method = 'card_on_delivery') EXECUTE FUNCTION public.capture_transfer_destination();
INSERT INTO public.order_transfer_destinations
  SELECT o.id, s.card_encrypted, s.card_key_version, coalesce(s.card_hash, o.store_id::text) FROM public.orders o JOIN public.stores s ON s.id=o.store_id
  WHERE o.payment_method='card_on_delivery' AND o.payment_status='unpaid'
    AND s.card_encrypted IS NOT NULL AND s.card_key_version IS NOT NULL;

CREATE TABLE public.order_transfer_claims (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders ON DELETE CASCADE,
  reference text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  state text NOT NULL DEFAULT 'submitted' CHECK (state IN ('submitted','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES public.profiles,
  reviewed_at timestamptz
);
CREATE TABLE public.verified_bank_credits (
  recipient_key text NOT NULL,
  reference text NOT NULL,
  order_claim uuid UNIQUE REFERENCES public.order_transfer_claims,
  subscription_request uuid UNIQUE REFERENCES public.payment_requests,
  CHECK (num_nonnulls(order_claim, subscription_request) = 1),
  PRIMARY KEY (recipient_key, reference)
);
ALTER TABLE public.verified_bank_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.verified_bank_credits FROM PUBLIC, anon, authenticated;
GRANT INSERT, SELECT ON public.verified_bank_credits TO service_role;
CREATE UNIQUE INDEX order_transfer_one_open_claim ON public.order_transfer_claims(order_id) WHERE state='submitted';
ALTER TABLE public.order_transfer_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_transfer_claims FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.order_transfer_claims TO service_role;
GRANT SELECT ON public.order_transfer_claims TO authenticated;
CREATE POLICY "Order parties see their transfer" ON public.order_transfer_claims FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id));
ALTER TABLE public.orders ADD COLUMN transfer_claim_id uuid REFERENCES public.order_transfer_claims(id) ON DELETE SET NULL;

CREATE FUNCTION public.protect_reviewed_order_amount() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- The fulfillment RPC recalculates subtotal plus delivery when changing status.
  -- Carry the existing line discount through this recalculation.
  IF OLD.total_amount < OLD.subtotal + OLD.delivery_fee
     AND NEW.subtotal = OLD.subtotal AND NEW.total_amount = NEW.subtotal + NEW.delivery_fee THEN
    NEW.total_amount := OLD.total_amount + NEW.delivery_fee - OLD.delivery_fee;
  END IF;
  IF OLD.payment_method='card_on_delivery' AND OLD.status IN ('accepted','preparing','ready','shipped','delivered')
    AND NEW.total_amount<>OLD.total_amount THEN
    RAISE EXCEPTION 'Xaridorga ko‘rsatilgan o‘tkazma summasini o‘zgartirib bo‘lmaydi.';
  END IF;
  IF OLD.transfer_claim_id IS NOT NULL AND OLD.payment_status IN ('pending','paid') AND
    (NEW.total_amount <> OLD.total_amount OR (OLD.status <> NEW.status AND NEW.status IN ('rejected','cancelled'))) THEN
    RAISE EXCEPTION 'To‘lov tekshiruvda yoki tasdiqlangan. Avval o‘tkazmani hal qiling.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER protect_order_transfer BEFORE UPDATE OF total_amount,status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.protect_reviewed_order_amount();

CREATE FUNCTION public.review_order_transfer(p_order uuid, p_actor uuid, p_action text, p_reference text, p_amount numeric, p_claim uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  o public.orders%ROWTYPE;
  c public.order_transfer_claims%ROWTYPE;
  owner_id uuid;
  new_payment_status text;
  recipient uuid;
  notice text;
  ref text := upper(trim(p_reference));
  denied constant jsonb := '{"ok":false}';
BEGIN
  SELECT * INTO o FROM public.orders WHERE id=p_order FOR UPDATE;
  IF NOT FOUND OR o.payment_method <> 'card_on_delivery' OR o.status NOT IN ('accepted','preparing','ready','shipped','delivered')
     OR p_amount IS NULL OR p_amount <= 0 OR p_amount <> o.total_amount OR p_claim IS NULL OR ref IS NULL OR (ref !~ '^[A-Z0-9-]{5,64}$' OR length(replace(ref,'-',''))<5)
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_actor AND NOT is_suspended) THEN RETURN denied; END IF;
  SELECT seller_id INTO STRICT owner_id FROM public.stores WHERE id=o.store_id;
  IF p_action IS NULL OR p_action NOT IN ('submit','approve','reject')
     OR (p_action='submit' AND o.customer_id<>p_actor)
     OR (p_action<>'submit' AND (p_actor<>owner_id OR p_actor=o.customer_id)) THEN RETURN denied; END IF;

  SELECT * INTO c FROM public.order_transfer_claims WHERE id=p_claim;
  IF FOUND AND (c.order_id<>p_order OR c.reference<>ref OR c.amount<>p_amount) THEN RETURN denied; END IF;
  IF p_action='submit' THEN
    IF c.id IS NOT NULL THEN RETURN jsonb_build_object('ok', c.state IN ('submitted','approved')); END IF;
    IF o.payment_status<>'unpaid' THEN RETURN denied; END IF;
    INSERT INTO public.order_transfer_claims(id,order_id,reference,amount) VALUES(p_claim,p_order,ref,p_amount);
    new_payment_status := 'pending';
    recipient := owner_id;
    notice := 'Xaridor bank operatsiyasi raqamini yubordi. Kartadagi kirimni tekshiring.';
  ELSE
    IF c.id IS NULL OR o.transfer_claim_id IS DISTINCT FROM c.id THEN RETURN denied; END IF;
    IF c.state<>'submitted' THEN
      RETURN jsonb_build_object('ok', (c.state='approved' AND p_action='approve') OR (c.state='rejected' AND p_action='reject'));
    END IF;
    IF o.payment_status<>'pending' THEN RETURN denied; END IF;
    IF p_action='approve' THEN
      INSERT INTO public.verified_bank_credits(recipient_key,reference,order_claim)
        SELECT recipient_key, replace(ref,'-',''), c.id FROM public.order_transfer_destinations WHERE order_id=o.id;
      IF NOT FOUND THEN RETURN denied; END IF;
    END IF;
    UPDATE public.order_transfer_claims SET state=CASE WHEN p_action='approve' THEN 'approved' ELSE 'rejected' END,
      reviewed_by=p_actor, reviewed_at=now() WHERE id=c.id;
    new_payment_status := CASE WHEN p_action='approve' THEN 'paid' ELSE 'unpaid' END;
    recipient := o.customer_id;
    notice := CASE WHEN p_action='approve' THEN 'Sotuvchi pul tushganini tasdiqladi.'
      ELSE 'Sotuvchi kirimni tasdiqlamadi. Bank operatsiyasi raqamini tekshiring.' END;
  END IF;
  UPDATE public.orders SET transfer_claim_id=p_claim, payment_status=new_payment_status WHERE id=o.id;
  UPDATE public.payment_records SET status=new_payment_status, amount=o.total_amount,
    provider_tx_id=CASE WHEN new_payment_status='paid' THEN ref END WHERE order_id=o.id AND provider='card_on_delivery';
  INSERT INTO public.notifications(user_id,title,message,type,link) VALUES
    (recipient,o.order_number,notice,'order',CASE WHEN p_action='submit' THEN '/sotuvchi/buyurtmalar' ELSE '/xaridor/buyurtmalar' END);
  INSERT INTO public.notifications_outbox(bot_type,chat_id,payload,dedupe_key)
    SELECT CASE WHEN p_action='submit' THEN 'seller' ELSE 'customer' END, telegram_chat_id,
      jsonb_build_object('text', notice || ' ' || regexp_replace(o.order_number,'[^A-Za-z0-9-]','','g')),
      'order-transfer:'||p_claim::text||':'||p_action FROM public.profiles
    WHERE id=recipient AND telegram_chat_id IS NOT NULL AND NOT is_suspended;
  RETURN jsonb_build_object('ok',true);
EXCEPTION WHEN unique_violation THEN RETURN denied;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.review_order_transfer(uuid,uuid,text,text,numeric,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_order_transfer(uuid,uuid,text,text,numeric,uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.transition_payment(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
-- Retain the platform destination issued with each independent web payment request.
CREATE TABLE public.web_transfer_destinations (
  request_id uuid PRIMARY KEY REFERENCES public.payment_requests ON DELETE CASCADE,
  card_encrypted text NOT NULL, card_key_version text NOT NULL, recipient_key text NOT NULL
);
ALTER TABLE public.web_transfer_destinations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.web_transfer_destinations FROM PUBLIC,anon,authenticated;
GRANT SELECT, INSERT ON public.web_transfer_destinations TO service_role;

CREATE FUNCTION public.create_web_subscription_transfer(p_user uuid, p_plan text, p_card text, p_version text, p_recipient text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE r jsonb;
BEGIN
  r := public.create_ai_stylist_payment(p_user,p_plan);
  INSERT INTO public.web_transfer_destinations VALUES ((r->>'id')::uuid,p_card,p_version,p_recipient)
    ON CONFLICT (request_id) DO NOTHING;
  RETURN r;
END;
$$;

CREATE FUNCTION public.confirm_web_subscription_transfer(p_request uuid,p_actor text,p_amount int,p_reference text,p_legacy_recipient text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  r public.payment_requests%ROWTYPE;
  result jsonb;
  ref text := replace(upper(trim(p_reference)),'-','');
  destination text;
BEGIN
  SELECT * INTO r FROM public.payment_requests WHERE id=p_request AND buyer_user_id IS NOT NULL FOR UPDATE;
  IF NOT FOUND OR ref IS NULL OR ref !~ '^[A-Z0-9]{5,64}$' THEN RETURN '{"success":false}'; END IF;
  IF p_amount IS DISTINCT FROM r.amount_uzs THEN RETURN '{"success":false,"reason":"wrong_amount"}'; END IF;
  IF r.status='approved' THEN
    RETURN jsonb_build_object('success',EXISTS (SELECT 1 FROM public.verified_bank_credits WHERE subscription_request=p_request AND reference=ref));
  END IF;
  IF r.status NOT IN ('submitted','late_submitted') OR NOT EXISTS (SELECT 1 FROM public.payment_receipts WHERE request_id=p_request)
    THEN RETURN '{"success":false}'; END IF;
  SELECT recipient_key INTO destination FROM public.web_transfer_destinations WHERE request_id=p_request;
  destination := coalesce(destination,p_legacy_recipient);
  IF nullif(destination,'') IS NULL THEN RETURN '{"success":false}'; END IF;
  INSERT INTO public.verified_bank_credits(recipient_key,reference,subscription_request) VALUES(destination,ref,p_request);
  result := public.approve_payment_request(p_request,p_actor);
  IF NOT coalesce((result->>'success')::boolean,false) THEN RAISE EXCEPTION 'Approval failed'; END IF;
  RETURN result;
EXCEPTION WHEN unique_violation THEN RETURN '{"success":false,"reason":"duplicate_reference"}';
END;
$$;

-- All entry points that grant a website purchase must have reconciled the bank credit.
CREATE FUNCTION public.require_web_payment_credit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.verified_bank_credits WHERE subscription_request=NEW.id) THEN
    RAISE EXCEPTION 'Web subscription requires a reconciled bank credit';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER web_payment_credit BEFORE UPDATE OF status ON public.payment_requests FOR EACH ROW
  WHEN (NEW.buyer_user_id IS NOT NULL AND OLD.status<>'approved' AND NEW.status='approved') EXECUTE FUNCTION public.require_web_payment_credit();
REVOKE EXECUTE ON FUNCTION public.create_web_subscription_transfer(uuid,text,text,text,text),
  public.confirm_web_subscription_transfer(uuid,text,int,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_web_subscription_transfer(uuid,text,text,text,text),
  public.confirm_web_subscription_transfer(uuid,text,int,text,text) TO service_role;

COMMIT;
