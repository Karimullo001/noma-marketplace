# NOMA — Muhitlar va Staging Qo'llanmasi (`ENVIRONMENTS.md`)

## 1. Uch Muhit Tuzilmasi
1. **Development (lokal):** `.env.local` (test Supabase yoki lokal).
2. **Staging:** Alohida Supabase loyihasi + Vercel Preview branch (`staging`) + Alohida test botlar.
3. **Production:** Asosiy Supabase (`yanwcmsmdwrfunxzvhwi.supabase.co`) + Vercel Production (`main`) + Asosiy botlar.

## 2. Siz Qo'lda Yaratishingiz Kerak Narsalar (Staging)
1. **Supabase Staging loyihasi:** Supabase Dashboard'da `noma-staging` loyihasini yarating.
2. **Test Botlar (BotFather):**
   - `@noma_test_customer_bot` → `TELEGRAM_CUSTOMER_BOT_TOKEN`
   - `@noma_test_seller_bot` → `TELEGRAM_SELLER_BOT_TOKEN`
   - `@noma_test_admin_bot` → `TELEGRAM_ADMIN_BOT_TOKEN`
3. **Vercel Preview Env O'zgaruvchilari:**
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (staging)
   - `TELEGRAM_*_BOT_TOKEN`, `TELEGRAM_*_WEBHOOK_SECRET` (har botga alohida random 32+ belgili secret)
   - `CRON_SECRET` (32+ belgili random secret)
   - `ENCRYPTION_KEYS` (`{"v1":"<64-hex-chars>"}`)
   - `BLIND_INDEX_KEY` (`<64-hex-chars>`)
   - `ADMIN_CHAT_IDS` (`7121005635,8826379163`)
   - `APP_BASE_URL` (Vercel preview URL)

## 3. Test Qo'riqchisi
`tests/setup.ts` har test ishga tushganda `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` production URL (`yanwcmsmdwrfunxzvhwi.supabase.co`) ga teng emasligini tekshiradi. Agar teng bo'lsa, test darhol to'xtaydi.
