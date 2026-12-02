# NOMA — Phase 1 security hardening

**Branch:** phase-1/security-hardening-2026-12-02  
**Scope:** application-layer hardening plus a database migration.  
**Production status:** not deployed; the migration has only been validated in a rolled-back transaction.

## Changes in this branch

- Telegram Mini App authentication is bound to the correct bot token, rejects future-dated data, and uses a five-minute freshness window.
- Telegram seller invitation and Telegram account-link codes use a dedicated server-only pepper. Static and service-role-key fallbacks were removed.
- Admin allowlists no longer contain source-code fallback IDs. Admin Telegram login now requires an active admin_users row, TOTP, and an explicit profile_id mapping.
- Initial admin TOTP provisioning uses ADMIN_TELEGRAM_EMAIL_MAP to bind the allowlisted Telegram ID to an existing profile whose role is admin.
- Telegram webhook update handling uses durable database leases and explicit completion/failure states. Internal handler failures return retryable 5xx responses.
- Payment receipt approval checks the Telegram allowlist, active admin record, role, and TOTP before calling the server-only approval RPC. Success is only reported after a successful RPC result.
- Outbox RPC failures are surfaced; notification sending no longer silently bypasses the durable outbox on database failure.
- The outbox uses processing consistently, supports expired-lease recovery, and accepts the payment bot type.
- Public store and product visibility requires store verification and product moderation approval. Checkout inserts are guarded against unapproved catalog rows.
- Client-side updates to platform-managed profile, store, product, and variant fields are blocked by database triggers.
- Jobs without registered handlers are not claimed and left stuck in processing. Unimplemented payment SLA monitoring is reported as skipped.
- Checkout supports cash or card at hand-over. Online Click/Payme acquiring remains disabled until real merchant credentials are supplied.
- ESLint is now configured and the current lint errors have been corrected.

## Database migration

File: supabase/migrations/20261202130511_phase1_security_hardening.sql

The migration:
- revokes client execution on public SECURITY DEFINER functions, retaining only the read-only identity helpers required by RLS;
- pins function search paths;
- aligns outbox constraints and claim/recovery semantics;
- adds a leased processed_updates state machine;
- hardens catalog RLS and managed-column protections;
- adds an explicit admin_users.profile_id relationship;
- blocks order-item creation from unapproved or unverified catalog entries.

**Validation performed:** the full migration was executed against the current Supabase schema inside BEGIN ... ROLLBACK. It completed successfully and the transaction was rolled back. No production schema changes were retained by that validation.

## Required server environment variables

All secrets below are server-side only. Never put them in NEXT_PUBLIC_*, client bundles, source control, logs, or example values.

- CODE_HASH_PEPPER — random dedicated secret, at least 32 characters. INVITATION_PEPPER is a legacy alias and must also meet the length requirement.
- ADMIN_CHAT_IDS — comma-separated Telegram user IDs. Takes precedence over legacy TELEGRAM_ADMIN_CHAT_ID.
- ADMIN_TELEGRAM_EMAIL_MAP — JSON object mapping each allowlisted Telegram user ID to the email of that user's existing profiles row with role=admin. Example shape only: {"123456789":"admin@example.com"}.
- TELEGRAM_ADMIN_BOT_TOKEN — the token for the admin bot specifically.
- Bot-specific webhook secrets: TELEGRAM_CUSTOMER_WEBHOOK_SECRET, TELEGRAM_SELLER_WEBHOOK_SECRET, TELEGRAM_ADMIN_WEBHOOK_SECRET, and TELEGRAM_PAYMENT_WEBHOOK_SECRET. The shared TELEGRAM_WEBHOOK_SECRET is retained only as a compatibility fallback.
- SUPABASE_SERVICE_ROLE_KEY — server-only; required by backend admin operations.

Before enabling Telegram admin access, provision the correct admin profile mapping, run /2fa_sozlash from an allowlisted Telegram admin account, and confirm TOTP is enabled. The migration adds the mapping column but does not invent or seed privileged admin identities.

## Verification run

The following command sequence passed on the branch after the application changes:

npm run typecheck
npm test -- --reporter=dot
npm run lint
npm run build
git diff --check

The existing tests use mocked handlers and do not prove live Telegram delivery, real HTTP concurrency, provider payment settlement, or a complete buyer-to-payout order lifecycle. A real browser/Telegram end-to-end run is still required in an isolated staging environment.

## Deployment blockers — do not promote to Production yet

1. The Vercel Preview environment currently shares the Production Supabase URL and keys. There is no separate staging Supabase project or Vercel custom environment. A Preview deployment could mutate production data.
2. The live admin_users table has no provisioned records, and the sole admin profile is not Telegram-linked. The first admin must be mapped and complete TOTP setup.
3. The only store is currently status=active but verification_status=pending; the only product is moderation_status=pending. The new policy deliberately hides this catalog until an admin approves it.
4. Click and Payme online provider flows are not implemented. MVP card payment is recorded only as card-at-hand-over; it is not an online acquiring transaction.
5. Delivery fees are still not calculated authoritatively by delivery zone at checkout.
6. The worker still has no registered jobs dispatcher, and payment SLA checks remain unimplemented. These are reported as skipped rather than falsely successful.
7. Checkout idempotency still uses a separate settings write rather than a single database transaction. The dual order status columns, mixed money representations, timestamp cleanup, and several performance/advisor findings remain follow-up work.
8. The Vercel Hobby plan is not suitable for the intended commercial marketplace launch; upgrade and operational limits need to be resolved before public launch.

## Release sequence

1. Create an isolated staging Supabase project/branch and separate Preview environment variables.
2. Configure the server-only variables listed above and provision the first admin identity; complete TOTP setup.
3. Apply the migration to staging, run SQL permission/RLS tests, then browser and Telegram Mini App E2E tests.
4. Test checkout, seller acceptance, delivery, manual payment review, returns, and outbox/job recovery end-to-end.
5. Apply the reviewed migration to Production only after the staging evidence is satisfactory; then deploy and monitor Production.


## MVP release scope (December 2026)

The first launch focuses on the core marketplace loop:
- Customer opens the Telegram Mini App, chooses an available product/variant, enters their phone and delivery address, and creates a seller-specific order.
- Customer chooses cash or card at hand-over. Card-at-hand-over is recorded separately; Click/Payme online charging is not claimed as live.
- Seller receives order number, products/variants/quantities, total, payment choice, customer phone and delivery address in the Seller Bot; seller can accept/reject and update fulfilment status.
- Customer receives order confirmation/status notifications through the Customer Bot.
- Two owner-controlled Telegram IDs may authenticate to the same existing admin profile. Each Telegram ID provisions and verifies its own TOTP secret.
- Admin can approve stores/products, suspend stores, hide products, inspect orders and manage seller applications.

Excluded from MVP: FBO/FBS/DBS warehouse routing, complex PIM/barcodes, advanced ML ranking, CPM/CPA advertising, BNPL, government/EDI integrations and online Click/Payme acquiring. These must not appear as active features until implemented and tested.
