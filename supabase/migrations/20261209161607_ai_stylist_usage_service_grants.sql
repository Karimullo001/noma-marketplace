-- The usage and reservation RPCs run as the backend's service_role.
GRANT SELECT ON public.subscriptions, public.specialist_coupons, public.ai_look_balances TO service_role;
GRANT SELECT (actor_id, action, details) ON public.audit_logs TO service_role;
GRANT INSERT (telegram_id, trial_remaining), UPDATE (monthly_used, monthly_period_end)
  ON public.ai_look_balances TO service_role;
GRANT SELECT (id), UPDATE (monthly_period_end) ON public.look_usage TO service_role;
