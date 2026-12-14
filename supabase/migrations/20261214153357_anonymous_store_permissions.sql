-- Remove inherited table SELECT. Preserve only public catalog fields.
REVOKE SELECT ON public.stores FROM PUBLIC, anon;
REVOKE SELECT (card_encrypted, card_hash, card_key_version) ON public.stores FROM PUBLIC, anon;
GRANT SELECT (
  id, seller_id, name, slug, description, logo_url, address, city, category, phone, social_links,
  status, rating, review_count, created_at, updated_at, location_verified_at, lat, lng,
  working_hours, delivery_mode, max_delivery_km, delivery_fee_zones, free_delivery_over_uzs,
  verification_status, rejection_reason, storefront_photo_url, is_founding_store, avg_rating,
  fulfillment_rate, completed_orders_count
) ON public.stores TO anon;
