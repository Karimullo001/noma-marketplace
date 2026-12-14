BEGIN;

-- New stores go through moderation even if an authenticated writer omits the field.
ALTER TABLE public.stores
  ALTER COLUMN verification_status SET DEFAULT 'pending';

-- Keep the existing permissive ownership policy and make this additional rule
-- restrictive so other permissive INSERT policies cannot weaken it.
DROP POLICY IF EXISTS "Require pending seller store on insert" ON public.stores;
CREATE POLICY "Require pending seller store on insert"
  ON public.stores AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (
      status = 'active'
      AND verification_status = 'pending'
      AND rejection_reason IS NULL
      AND location_verified_at IS NULL
      AND card_encrypted IS NULL
      AND card_key_version IS NULL
      AND card_hash IS NULL
      AND rating = 0
      AND review_count = 0
      AND is_founding_store = false
      AND avg_rating = 5
      AND fulfillment_rate = 100
      AND completed_orders_count = 0
    )
  );

COMMIT;
