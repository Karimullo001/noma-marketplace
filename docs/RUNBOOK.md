# NOMA — Favqulodda Holatlar Qo'llanmasi (`RUNBOOK.md`)

## 1. Bot javob bermasa
1. `/api/health` endpointni tekshiring (`curl https://<domain>/api/health`).
2. `scripts/smoke.mjs` ni ishga tushiring (`getWebhookInfo` da `last_error_message` va `pending_update_count` ni ko'ring).
3. Agar webhook o'chgan bo'lsa: `node scripts/register-webhooks.mjs https://<domain>`.
4. Vercel loglarida 5xx xatolarni tekshiring.

## 2. Outbox yig'ilib qolsa (`pending` > 50 yoki `dead`)
1. `/api/cron/worker` oxirgi ishlagan vaqtini `metrics_daily` / `/api/health` da tekshiring.
2. `pg_cron` joblari faolligini Supabase SQL Editor'da tekshiring: `SELECT * FROM cron.job;`.
3. Telegram `429 Too Many Requests` bo'lsa, `next_attempt_at` avtomatik `retry_after` bilan yangilanadi.

## 3. Noto'g'ri migratsiya yoki jiddiy nosozlik
1. **Vercel Rollback:** Vercel Dashboard → Deployments → oldingi barqaror deploy → "Promote to Production".
2. **Feature Flag o'chirish:** `feature_flags` jadvalida muammoli flagni `enabled = false` qiling (kodni o'zgartirmasdan).

## 4. Kalit sizib chiqsa (`ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`, Bot Token)
1. Darhol yangi kalit qo'shing (`ENCRYPTION_KEYS` JSON da `v2`), `scripts/rotate-key.mjs` ni ishga tushiring.
2. BotFather'da `/revoke` orqali bot tokenini yangilang va `register-webhooks.mjs` ni qayta ishga tushiring.
3. Vercel env o'zgaruvchilarini yangilab redeploy qiling.
