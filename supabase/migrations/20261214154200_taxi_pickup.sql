ALTER TABLE public.orders ADD COLUMN requires_pickup_code boolean NOT NULL DEFAULT false,
  ADD COLUMN pickup_expires_at timestamptz, ADD COLUMN offer_version text, ADD COLUMN offer_accepted_at timestamptz;
CREATE TABLE public.order_pickup_codes (
  order_id uuid PRIMARY KEY REFERENCES public.orders ON DELETE CASCADE,
  code text NOT NULL, attempts int NOT NULL DEFAULT 0, retry_at timestamptz
);
ALTER TABLE public.order_pickup_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_pickup_codes FROM PUBLIC,anon,authenticated;
GRANT SELECT,UPDATE,INSERT,DELETE ON public.order_pickup_codes TO service_role;

CREATE FUNCTION public.record_handoff() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NEW.status='ready' AND NEW.fulfillment_type='pickup' AND NEW.requires_pickup_code THEN
    NEW.pickup_expires_at := public.add_business_minutes(NEW.store_id,now(),120);
    INSERT INTO public.order_pickup_codes(order_id,code)
      VALUES(NEW.id,lpad((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,7))::bit(28)::int % 10000)::text,4,'0'));
  ELSIF NEW.status IN ('delivered','cancelled','rejected') THEN
    DELETE FROM public.order_pickup_codes WHERE order_id=NEW.id;
    IF NEW.status='delivered' THEN
      NEW.delivered_at:=now();
      IF NEW.fulfillment_type='pickup' THEN NEW.picked_up_at:=now(); END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER record_handoff BEFORE UPDATE OF status ON public.orders FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.record_handoff();

-- Anonymous and signed-in catalog writers cannot self-approve a listing.
CREATE FUNCTION public.review_new_listings() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF current_user='authenticated' THEN
    IF TG_OP='INSERT' OR (NEW.name,NEW.description,NEW.images,NEW.category_id)
      IS DISTINCT FROM (OLD.name,OLD.description,OLD.images,OLD.category_id) THEN
      NEW.moderation_status:='pending'; NEW.is_active:=false;
    ELSIF NEW.moderation_status<>'approved' THEN NEW.is_active:=false; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER zz_listing_review BEFORE INSERT OR UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.review_new_listings();
GRANT UPDATE(name,description,address,city,category,phone,logo_url,social_links) ON public.stores TO authenticated;
GRANT INSERT ON public.brands TO authenticated;
