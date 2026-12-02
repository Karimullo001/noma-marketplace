# NOMA — Phase 1 Security Remediation Runbook

**Branch:** `security/remediation-phase1-20261201`  
**Production branch:** `main` (unchanged by this remediation)  
**Scope:** code hardening, a forward-only Supabase migration, tests, and deployment safeguards.

## 1. Safety boundary and current deployment model

This work was prepared on a separate Git branch. No SQL migration was applied to the connected Production Supabase project, and no Production deployment was promoted.

The connected Supabase project is `yanwcmsmdwrfunxzvhwi`. At audit time it was the only NOMA Supabase project. Vercel Preview variables also pointed to that Production project. Therefore:

- Never run the new migration against Production as a Preview test.
- Create a separate Supabase staging project first.
- Configure Vercel Preview with only the staging project's URL, anon key, and service-role key.
- The code now fails closed when `VERCEL_ENV=preview` and the configured URL points to the known Production project reference. This is a guardrail, not a substitute for staging.
- The new migration is forward-only. It does not include an automatic down migration.

**Production snapshot observed on 2026-12-02 (read-only):** one store exists and none has an admin-verified map location; 5 profiles exist, 3 have linked Telegram IDs, and 0 have verified phone hashes; AI balance, AI usage, subscriptions, and orders currently have no rows. This is not test data and was not modified. Until SMS is configured/verified and the store location is confirmed, the free AI trial and checkout safeguards will block those flows by design.

## 2. Changes included in this branch

### Database and authorization

- Revokes browser-role execution from `SECURITY DEFINER` functions by default, grants server-side `service_role`, then restores only the three small identity helpers that are used by RLS.
- Sets a fixed `pg_catalog, public` search path for existing public `SECURITY DEFINER` functions.
- Revokes direct writes to profiles, stores, products, product variants, and orders from `anon` / `authenticated`. Also revokes residual column-level INSERT/UPDATE grants on those tables. Profile users retain only basic profile-field updates.
- Requires an approved product and verified active store for public catalog visibility.
- Corrects the seller store UPDATE policy's uncorrelated self-comparison.
- Synchronizes the legacy `orders.status` and newer `orders.order_status` fields while both state models remain in the application.
- Replaces the `set_updated_at` trigger implementation with absolute `NOW()` timestamps and fixes future defaults that cast Tashkent wall-clock time into `timestamptz`.
- Rebuilds checkout as a server-only transaction: product/store moderation is checked again, stock availability subtracts reserved units, customer/store map coordinates are validated, and delivery fee is computed from the store's configured 0–3 / 3–7 / 7+ km zones plus free-delivery threshold.
- Adds checkout idempotency storage and an RPC wrapper: a retry with the same user/key/payload returns the original order; a different payload with the same key returns a conflict. Daily cleanup removes keys older than 30 days.
- Allows `card_on_delivery` as a distinct order and payment-record method. It means card payment to the seller at delivery; it is not an online card gateway.
- Replaces the legacy order/payment transition functions with server-only, fixed-search-path versions. An order cannot move to `delivered` while an online payment is unpaid; sellers cannot unilaterally change the buyer-approved checkout delivery fee.
- Adds a seller payment-receipt endpoint for cash/card-on-delivery orders only. It is available only after `delivered`, rechecks store ownership both in the API and SQL, updates `orders.payment_status` plus the latest `payment_records` row in one transaction, and writes an audit event. Replayed confirmation requests are idempotent. If the customer has a linked Telegram chat ID, the same SQL transaction enqueues a customer-bot receipt in `notifications_outbox` using an order-scoped dedupe key; the worker handles delivery and retries.
- Customer and seller order views now show the explicit payment state; admin web and Telegram analytics report GMV separately from seller-paid order value and outstanding payment amounts.
- Enforces store coordinate pairs and valid latitude/longitude ranges in the database; store approval requires admin-verified coordinates.
- Returns only known checkout business-rule errors to the buyer; unexpected SQL/constraint errors are logged as a SQLSTATE warning and returned as a generic server error.
- Allows `payment` as a notification outbox bot type, fixes the outbox claim state, increments attempts when a lease is claimed, and dead-letters stale final attempts.
- Adds an atomic database rate-limit RPC for shared Vercel/serverless instances.
- Adds a service-role-only RPC for one-time Admin Telegram account linking.
- Adds explicit admin UI/API workflows for approving or rejecting stores and products, including rejection reasons.
- Routes seller store/product/variant/inventory writes through server-side service-role clients only after seller role and store ownership checks; newly created/edited products enter pending moderation.
- Moves seller working hours into the normalized weekly `stores.working_hours` JSONB column instead of `social_links`.
- Customer profile phone updates are server-side, use AES-256-GCM ciphertext + a keyed blind index, and reject duplicates; ordinary authenticated users still cannot update protected phone metadata.

- AI Stylist quota is keyed by authenticated Supabase user UUID (`user:<profiles.id>`); it is no longer keyed by guest-supplied IDs or inferred from audit logs.
- Free AI trial requires an SMS-verified `profiles.phone_hash` when `TRIAL_REQUIRES_PHONE=true`. The Production project currently has no verified phone hashes, so the SMS provider must be configured before enabling trials.
- Paid AI plan entitlement currently comes from the manual Telegram payment flow and is stored against the linked `profiles.telegram_id`. The customer must link their Telegram account to the NOMA profile for the web AI Stylist to detect that subscription.
- Monthly AI usage is bound to `subscriptions.period_end`; a new billing period resets monthly usage once. Daily caps use the Tashkent calendar date. Refunds affect only the billing period and day on which the usage was reserved.

### Telegram and server-side code

- Admin IDs no longer have a hard-coded source-code fallback. Configure `ADMIN_CHAT_IDS` (comma-separated Telegram user IDs). The old `TELEGRAM_ADMIN_CHAT_ID` variable remains a backward-compatible fallback.
- Webhook secrets are compared using a timing-safe comparison.
- Telegram Mini App `initData` defaults to a five-minute freshness window and rejects future-dated `auth_date` values (30-second clock-skew tolerance).
- Telegram link-code hashing requires a configured pepper of at least 32 characters. The weak literal and service-role-key fallback are removed.
- Admin Telegram webhook authorization checks the actual Telegram sender and rejects group chats for privileged admin actions.
- Payment approval now requires the sender to be in the admin allow-list, an active `admin_users` entry with the correct role, TOTP enabled, and an unexpired TOTP session.
- The Admin dashboard now has a Telegram / 2FA setup page. It creates a one-time, 10-minute linking code; the code is stored as a hash.
- Telegram update idempotency is fail-closed if the service-role client or database write is unavailable. If a webhook handler catches a processing failure after claiming an update, it releases that claim and returns HTTP 503 so Telegram can retry. A hard process termination before the catch handler runs can still leave a claim until the seven-day cleanup; a lease-based state machine remains future work.
- The outbox is dispatched only after the worker claims a processing lease. Delivery semantics are **at-least-once**, not exactly-once: a process crash after Telegram accepts a message but before the database acknowledgement can result in a duplicate retry.
- Daily cleanup deletes Telegram processed-update claims older than 7 days and checkout idempotency records older than 30 days. It returns 503 if database deletion or heartbeat persistence fails.
- Jobs are intentionally not claimed until a real job-handler registry exists. The payment-SLA placeholder is explicitly reported as unimplemented rather than as a successful check.

### CI and backups

- CI runs Node 22, dependency installation, a hard-gated `npm audit`, TypeScript typecheck, Vitest, and a Next.js production build with dummy non-production configuration.
- The encrypted backup workflow fails when required GitHub secrets are missing. It encrypts the dump, decrypts it for archive-structure verification, and requires a non-empty uploaded artifact.
- `.env.example` has been aligned with the actual runtime variables.

## 3. Required environment variables

Set these only in the corresponding environment. Do not paste values into issue comments, logs, documentation, or Git.

| Variable | Purpose | Required for |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | Preview / Production |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase public anon key | Preview / Production |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only privileged key | Preview / Production |
| `ADMIN_EMAILS` | Google-authenticated admin email allow-list | Admin panel |
| `ADMIN_CHAT_IDS` | Telegram admin user IDs, comma-separated | Admin bot and payment approvals |
| `CODE_HASH_PEPPER` or `INVITATION_PEPPER` | HMAC key, at least 32 random characters | Seller/Admin link codes |
| `TELEGRAM_ADMIN_BOT_TOKEN` | Admin bot token | Admin Telegram link / 2FA |
| `TELEGRAM_PAYMENT_BOT_TOKEN` | Payment bot token | Payment review bot |
| `TELEGRAM_ADMIN_WEBHOOK_SECRET` | Admin webhook secret | Admin webhook |
| `TELEGRAM_PAYMENT_WEBHOOK_SECRET` | Payment webhook secret | Payment webhook |
| `CRON_SECRET` | Internal cron bearer secret | Worker and cron routes |
| `ENCRYPTION_KEYS` | Versioned JSON encryption key ring | Encrypted sensitive fields |
| `BLIND_INDEX_KEY` | HMAC blind-index key | Phone/card duplicate checks |
| `OPENAI_API_KEY` | AI Stylist server API key | AI Stylist |
| `APP_BASE_URL` / `NEXT_PUBLIC_SITE_URL` | Canonical app URL | Bot links and cron |

For backups, add GitHub Actions secrets `SUPABASE_DB_URL` and `BACKUP_ENCRYPTION_PASSPHRASE`. The workflow intentionally fails rather than showing a green check if either is absent.

Set actual credentials to Vercel's **Sensitive** environment-variable type where supported, especially service-role keys, bot tokens, webhook secrets, encryption keys, peppers, and cron secrets. Do not read/decrypt secret values merely to change metadata; preserve existing values through the Vercel dashboard or a trusted secret manager.

## 4. Staging setup and migration procedure

1. Create a new Supabase project dedicated to NOMA staging. Choose the database password and region deliberately; do not reuse Production credentials.
2. Apply the repository's schema and feature migrations to staging in a controlled order. **First reconcile migration history**: the live project's recorded migration versions do not exactly match the repository migration filenames. Use the Supabase CLI migration list and a dry run to understand which migrations staging needs. Do not blindly push the entire directory into an already-initialized database.
3. Configure Vercel Preview with the new staging URL, anon key, and service-role key. Remove Production Supabase credentials from Preview. Keep Production variables scoped to Production only.
4. Confirm the Preview site can read and write staging data, and cannot reach Production. The runtime guard should also reject the Production project URL when `VERCEL_ENV=preview`.
5. Apply `supabase/migrations/20261201225000_production_hardening.sql` to the staging database only after its schema and migration history are aligned. Use a transaction-aware SQL client with stop-on-error enabled.
6. Run the security and smoke checks below. Fix any staging-specific compatibility issue before planning Production rollout.

### Staging verification queries

Check SECURITY DEFINER permissions:

```sql
SELECT
  p.oid::regprocedure AS function_signature,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef
ORDER BY 1;
```

Expected: browser roles cannot execute server-only functions. `is_admin()`, `is_seller()`, and `current_store_id()` are intentional exceptions because RLS policies call them.

Check browser DML privileges:

```sql
SELECT table_name, grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name IN ('profiles', 'stores', 'products', 'product_variants', 'orders')
  AND grantee IN ('anon', 'authenticated')
  AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE');

SELECT table_name, column_name, grantee, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public'
  AND table_name IN ('profiles', 'stores', 'products', 'product_variants', 'orders')
  AND grantee IN ('anon', 'authenticated')
  AND privilege_type IN ('INSERT', 'UPDATE');
```

Expected: no writes except `authenticated` UPDATE grants for `profiles.full_name`, `profiles.avatar_url`, and `profiles.clothing_sizes`.

Check the outbox contract:

```sql
SELECT conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid = 'public.notifications_outbox'::regclass;

SELECT proname, pg_get_functiondef(oid)
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname = 'claim_outbox_batch';
```

Expected: the bot-type check permits `payment`; claimed rows use `processing`; attempt count increments at claim; expired processing rows can be reclaimed or dead-lettered.

## 5. Functional smoke-test matrix

Run on staging with test accounts and test bots only:

- **Catalog moderation:** an unapproved store and a pending/rejected/hidden product do not appear in public catalog queries; approved products in approved active stores do.
- **Seller authorization:** a seller cannot directly update product moderation, rating, report, sales, store verification, store metrics, stock-reserved, profile role, Telegram IDs, or order payment state through the anon/authenticated Supabase keys.
- **Checkout:** another customer's cart cannot be checked out by changing a request body; stock decrement remains atomic; pending/rejected/hidden products and unverified stores are rejected; delivery fee and distance match the configured zone; a repeated key with the same payload returns the same order response, while a different payload with that key returns 409.
- **Payment:** seller payment confirmation is available only for the seller's own delivered cash/card-on-delivery order. It changes order payment state and payment record together; duplicate requests do not duplicate notifications. Unpaid Click/Payme orders cannot be delivered or manually marked paid.
- **AI quota:** a new `subscriptions.period_end` resets monthly usage once; daily cap follows Asia/Tashkent date; an older-period refund cannot reduce the current period; failed generation refunds quota once.
- **Store onboarding:** admin enters the seller's real Google Maps latitude/longitude, verifies the pin, and only then approves the store. Never use example or guessed coordinates.
- **Order states:** exercise legacy status updates and v2 state transitions; verify the two order status columns stay in sync for delivery and pickup.
- **Payment approval:** unauthenticated Telegram user, allow-listed user without active admin row, inactive admin, wrong role, or expired TOTP session cannot approve; active payment reviewer with fresh TOTP can approve exactly once.
- **Admin link:** a valid one-time admin code links only the matching admin profile; reused, expired, mismatched, or non-private-chat attempts fail.
- **Telegram freshness:** valid fresh signed initData succeeds; stale and future-dated values fail.
- **Outbox:** a job is sent only after claim; failures back off; a worker crash releases through lease expiry; final expired leases become dead. Verify at-least-once behavior and tolerate duplicate delivery.
- **Rate limiting:** parallel attempts across server instances increment atomically and lock at the configured threshold.
- **Preview isolation:** verify Preview uses staging project ref, and that pointing it to Production disables Supabase clients.
- **Backup:** run the workflow manually on staging; confirm the encrypted artifact exists, decrypts, and `pg_restore --list` validates it. Perform a restore drill into a disposable database, not Production.

## 6. Production rollout checklist

Production rollout is a separate controlled change and must not be triggered from this branch automatically.

- [ ] Staging project exists and has a reconciled migration history.
- [ ] Vercel Preview points only to staging; Preview and Production secrets are scoped separately.
- [ ] Staging migration applied successfully and all smoke tests pass.
- [ ] CI passes for the exact commit proposed for merge.
- [ ] Encrypted backup is current and a restore drill has succeeded.
- [ ] Admin account has Telegram linked and TOTP enabled; payment approver IDs are confirmed in `ADMIN_CHAT_IDS`.
- [ ] Outbox delivery, cron route health, and seller/customer workflows are verified with test data.
- [ ] Production migration window, verification queries, and rollback/forward-fix owner are agreed.
- [ ] Apply the hardening migration to Production only after reviewing staging results and the migration history diff.
- [ ] Verify ACLs, policies, catalog visibility, admin login, checkout, and Telegram outbox immediately after rollout.

Do not merge merely because the Preview build is green. A build does not validate live Postgres policies, migration history, Telegram webhook delivery, backups, or payment operations.

## 7. Known remaining work — not represented as complete

The remediation branch deliberately does not claim that these product capabilities are finished:

1. The `jobs` table has no complete registered handler/dispatcher. The worker no longer claims jobs until handlers exist.
2. Payment SLA checking is a placeholder and is now reported as not implemented.
3. Returns/exchanges have database state transitions but no complete buyer/seller API and UI workflow was present in the audited branch.
4. Seller credit accrual/settlements exist in SQL, but a complete seller payout workflow/provider reconciliation is not implemented.
5. No live Click/Payme checkout gateway or escrow/split-settlement flow was verified. `card_on_delivery` is now a distinct method meaning card payment to the seller at delivery; it is not an online payment gateway, escrow, or split settlement. The seller's manual paid confirmation is explicitly blocked for Click/Payme methods; those methods remain disabled at checkout until provider signature verification, callback idempotency, reconciliation and refund flows are implemented.
6. Checkout now applies configured delivery zones server-side and shows the returned subtotal, delivery fee, distance, and total. It requires a customer map coordinate and an admin-verified store coordinate. The current Production store has no verified coordinates, so checkout remains blocked until an administrator verifies its real location.
7. Telegram webhook failures caught by the route now release the claim and return 503; successful claims are retained for seven days. A hard process crash that bypasses the route catch can still leave a claim until cleanup, so a durable lease-based state machine remains a separate enhancement.
8. The timestamp migration corrects future defaults and trigger writes; existing historic `timestamptz` values are not automatically backfilled. Audit existing data before any conversion.
9. The GitHub repository remains public. This branch removes hard-coded admin ID fallbacks and weak link-code pepper fallbacks, but repository visibility and a full historical secret scan still need owner review. Rotate any real credential ever committed to Git.
10. The normal PR CI now fails if `npm audit` reports any vulnerability. Re-run CI on the exact final PR head before merge; the audit check alone does not prove all runtime dependencies and external services are safe.
11. The hardening SQL migration has **not** been executed against a staging Postgres database. Current CI verifies application code, static migration invariants, tests and build, but does not execute the PL/pgSQL migration against a real database. Creating a separate staging Supabase project, reconciling migration history, applying the migration there and running the SQL verification/smoke matrix is a mandatory merge blocker.

## 8. Rollback and incident handling

- Do not attempt to reverse this migration with an unreviewed down script. ACL, trigger, policy, and state synchronization changes are interdependent.
- If staging validation fails, discard/recreate the staging project or apply a reviewed corrective migration.
- If a Production rollout later causes an issue, stop further deploys, preserve logs and database snapshots, and apply a forward-fix after identifying the exact failed policy/function.
- Restore from backup only after verifying the target database and restore plan. Never restore a staging dump over Production.
- Rotate any potentially exposed tokens, peppers, webhook secrets, encryption keys, and payment details. Never paste them into chat or GitHub issues.
