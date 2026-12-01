-- NOMA V2 Seed Data (app_settings, feature_flags all disabled by default)

INSERT INTO public.feature_flags (key, enabled, rollout_pct, description) VALUES
  ('pickup_nudge', false, 50, 'Faza 2.5: Do''kondan olib ketish maslahati (A/B 50%)'),
  ('payment_bot', false, 100, 'Faza 3: To''lov cheklari boti va obunalar'),
  ('ai_payment_hint', false, 100, 'Faza 3.4: Chek summasi bo''yicha AI maslahat'),
  ('ai_stylist_v2', false, 100, 'Faza 4: Tarifli AI Stilist va limitlar'),
  ('seller_subscriptions', false, 100, 'Faza 5: Sotuvchi obunalari va ranking'),
  ('returns_module', false, 100, 'Faza 6: Qaytarish va almashtirish moduli'),
  ('subsidy_enabled', false, 100, 'Faza 6.7: Specialist kupon va NOMA ballari subsidiyasi')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.app_settings (key, value, is_encrypted) VALUES
  ('ai_plans', '{"standard":{"price_uzs":29000,"monthly_limit":60,"daily_cap":10},"pro":{"price_uzs":79000,"monthly_limit":200,"daily_cap":30},"specialist":{"price_uzs":160000,"monthly_limit":300,"daily_cap":50}}'::jsonb, false),
  ('ai_packs', '{"pack_20":{"looks":20,"price_uzs":15000},"pack_50":{"looks":50,"price_uzs":33000}}'::jsonb, false),
  ('seller_plans', '{"start":{"price_uzs":0,"product_limit":30},"korinish":{"price_uzs":59000,"product_limit":150},"top":{"price_uzs":149000,"product_limit":500},"boost_day":{"price_uzs":9000,"duration_hours":24}}'::jsonb, false),
  ('platform_limits', '{"ai_free_trial_looks":3,"trial_requires_phone":true,"seller_accept_sla_min":10,"reservation_hold_min":120,"return_window_days":3,"max_nudge_km":3,"max_promo_km":7}'::jsonb, false)
ON CONFLICT (key) DO NOTHING;
