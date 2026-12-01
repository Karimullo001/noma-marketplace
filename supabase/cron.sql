-- NOMA V2 Cron Schedules (Supabase pg_cron + pg_net)
-- Run in Supabase SQL Editor after replacing <APP_BASE_URL> and <CRON_SECRET>

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 1. Worker (outbox, jobs, reservations, payments-sla) — every 1 minute
SELECT cron.schedule(
  'noma-worker-1m',
  '* * * * *',
  $$
  SELECT net.http_post(
    url := '<APP_BASE_URL>/api/cron/worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <CRON_SECRET>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);

-- 2. Warm webhook routes — every 4 minutes
SELECT cron.schedule(
  'noma-warm-4m',
  '*/4 * * * *',
  $$
  SELECT net.http_post(
    url := '<APP_BASE_URL>/api/cron/warm',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <CRON_SECRET>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);

-- 3. Subscriptions check — daily at 09:00 Asia/Tashkent (04:00 UTC)
SELECT cron.schedule(
  'noma-subscriptions-daily',
  '0 4 * * *',
  $$
  SELECT net.http_post(
    url := '<APP_BASE_URL>/api/cron/subscriptions',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <CRON_SECRET>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);

-- 4. Cleanup — daily at 03:00 UTC (08:00 Tashkent)
SELECT cron.schedule(
  'noma-cleanup-daily',
  '0 3 * * *',
  $$
  SELECT net.http_post(
    url := '<APP_BASE_URL>/api/cron/cleanup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <CRON_SECRET>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);

-- 5. Weekly reports — Mondays 04:00 UTC (09:00 Tashkent)
SELECT cron.schedule(
  'noma-reports-weekly',
  '0 4 * * 1',
  $$
  SELECT net.http_post(
    url := '<APP_BASE_URL>/api/cron/reports',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <CRON_SECRET>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);
