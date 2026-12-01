# NOMA V2 — Ma'lumotlar Bazasi Moslik Xaritasi (`SCHEMA_MAP.md`)

Mavjud jadvallar va ustunlar nomlari o'zgartirilmaydi. Promptlardagi namunaviy nomlar loyihadagi haqiqiy nomlarga quyidagicha moslashtirilgan:

| Prompt / Umumiy Qoida Nomi | Loyihadagi Haqiqiy Nom | Izoh |
|---|---|---|
| `users` | `public.profiles` | `id` (UUID, `auth.users`), `telegram_id`, `role`, `is_suspended` |
| `stores` | `public.stores` | `seller_id` → `profiles.id`, `status` |
| `products` | `public.products` | `store_id`, `is_active`, `is_archived` |
| `product_variants` | `public.product_variants` | Mavjud ustun: `stock_quantity` (Faza 2 da `reserved`, `sku`, `active` qo'shiladi) |
| `products.stock` | `product_variants.stock_quantity` | Zaxira variant darajasida saqlanadi |
| `orders` | `public.orders` | `customer_id`, `store_id`, `status`, `payment_status`, `total_amount` |
| `order_items` | `public.order_items` | `order_id`, `product_id`, `variant_id`, `quantity`, `unit_price` |
| `customer_addresses` | `public.addresses` | `user_id` → `profiles.id` |
| `audit_log` | `public.audit_logs` | `actor_id`, `actor_email`, `action`, `entity_type`, `entity_id`, `details`, `prev_hash`, `row_hash` |
| `notifications_outbox` | `public.notifications_outbox` | `bot_type`, `chat_id`, `payload`, `status`, `attempts`, `next_attempt_at`, `deliver_after`, `locked_until`, `dedupe_key` |
| `processed_updates` | `public.processed_updates` | `bot_type`, `update_id`, `created_at` |
| `jobs` | `public.jobs` | `type`, `payload`, `run_at`, `status`, `attempts`, `locked_until`, `last_error` |
| `app_settings` | `public.app_settings` | `key`, `value`, `is_encrypted`, `key_version`, `updated_at` |
| `feature_flags` | `public.feature_flags` | `key`, `enabled`, `rollout_pct`, `description` |
| `admin_users` | `public.admin_users` | `telegram_id`, `role`, `totp_secret_encrypted`, `totp_enabled`, `is_active` |
| `metrics_daily` | `public.metrics_daily` | `metric_date`, `data` |
