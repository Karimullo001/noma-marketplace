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

| 8 | Alohida Supabase staging loyihasi yaratilgan; Vercel Preview faqat staging URL/anon/service-role ishlatadi; migration history staging'da reconciled | ⬜ | Egasi |
| 9 | `npm audit`, typecheck, Vitest, production build va migration-specific regressiya testlari PR head'da green | ⬜ | Muhandis |
| 10 | SMS provider sozlangan; SMS OTP ishlaydi; test profilida `phone_hash` tasdiqlangan; free AI trial faqat shundan keyin yoqiladi | ⬜ | Egasi |
| 11 | Admin do'konning haqiqiy Google Maps koordinatasini tekshirgan; `location_verified_at` bor; delivery_mode, max_delivery_km, delivery_fee_zones va free-delivery limit tasdiqlangan | ⬜ | Admin |
| 12 | Checkout staging'da naqd/karta-yetkazish, bir nechta store, delivery fee, stock/rezerv, takroriy idempotency request va out-of-zone manzil bilan sinovdan o'tgan | ⬜ | Muhandis |
| 13 | 4 Telegram webhook uchun secret, getWebhookInfo, update retry, duplicate, callback latency va outbox delivery staging'da tekshirilgan | ⬜ | Muhandis |
| 14 | Production'ga rollout oldidan encrypted backup + restore drill bajarilgan; Production migration faqat staging pass va migration diff tasdiqlangandan keyin | ⬜ | Egasi |
| 15 | To'lov modeli foydalanuvchiga aniq ko'rsatilgan: `card_on_delivery` — kuryerga/sotuvchiga yetkazishda karta; Click/Payme online gateway, escrow va seller payout hali alohida loyiha | ⬜ | Egasi |

| 16 | Seller COD payment smoke-test: faqat o'z do'koni, faqat delivered order, faqat naqd/karta-yetkazish; order + payment ledger + audit bitta tranzaksiyada yangilanadi; duplicate tasdiq qayta xabar yubormaydi | ⬜ | Muhandis |
| 17 | Unpaid Click/Payme order delivered bo'lmasligi; seller delivery fee'ni checkout'da tasdiqlangan qiymatdan o'zgartira olmasligi staging'da tekshirilgan | ⬜ | Muhandis |
| 18 | Admin analytics'da GMV, sotuvchiga to'langan va to'lov kutilayotgan summalar alohida; Telegram admin statistikasi bilan mos | ⬜ | Muhandis |
