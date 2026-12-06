// Store data needed by the seller cabinet, deliberately excluding managed payout fields.
export const STORE_SAFE_COLUMNS =
  "id, seller_id, name, slug, description, logo_url, address, city, category, phone, social_links, status, verification_status, rejection_reason, rating, review_count, created_at, updated_at";
