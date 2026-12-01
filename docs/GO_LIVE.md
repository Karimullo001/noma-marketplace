# NOMA V2 — Go-Live Tekshiruv Ro'yxati (`GO_LIVE.md`)

| # | Band | Holat | Mas'ul |
|---|---|---|---|
| 1 | Vercel Production env to'liq (Supabase, 4 bot token + secret, `CRON_SECRET`, `ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`, `OPENAI_API_KEY`, `ADMIN_CHAT_IDS`, `APP_BASE_URL`) | ⬜ | Egasi |
| 2 | `supabase/cron.sql` joblari faol (`noma-worker-1m`, `noma-warm-4m`, `noma-subscriptions-daily`, `noma-cleanup-daily`, `noma-reports-weekly`) | ⬜ | Egasi |
| 3 | BotFather sozlamalari (4 ta bot: Xaridor, Sotuvchi, Admin, To'lov) va `scripts/register-webhooks.mjs` | ⬜ | Egasi |
| 4 | Kamida 2 ta Admin ID va TOTP (`/2fa_sozlash`, `/tasdiq`) sozlangan | ⬜ | Egasi |
| 5 | To'lov rekviziti (`/rekvizit`) tekshirilgan va jonli 1 000 so'mlik sinov o'tkazmasi + `/qaytarish` bajarilgan | ⬜ | Egasi |
| 6 | Feature flag'lar sukut bo'yicha `false` — bosqichma-bosqich yoqish (`pickup_nudge` → `ai_stylist_v2` → `seller_subscriptions`) | ✅ | Muhandis |
| 7 | `scripts/smoke.mjs` va `.github/workflows/backup.yml` (GitHub Secrets) faollashtirilgan | ⬜ | Egasi |
