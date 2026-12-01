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
   - `ADMIN_CHAT_IDS` (`<ADMIN_TELEGRAM_USER_ID_1>,<ADMIN_TELEGRAM_USER_ID_2>`; haqiqiy ID'larni faqat Vercel Environment Variables'da saqlang)
   - `APP_BASE_URL` (Vercel preview URL)

## 3. Preview xavfsizlik qo'riqchisi
- Preview `NEXT_PUBLIC_SUPABASE_URL` Production loyihasiga (`yanwcmsmdwrfunxzvhwi`) qarasa, ilova Supabase clientlarini yaratmaydi. Staging loyihasi yaratilgandan keyin Preview env qiymatlarini faqat staging URL/keys bilan almashtiring.
- Hozir alohida staging Supabase loyihasi mavjud emas. Shuning uchun Production migrationni Preview'da sinash mumkin emas.
- `ADMIN_CHAT_IDS` va bot tokenlari Preview'da faqat test botlarga tegishli bo'lishi kerak.
- Backup workflow `SUPABASE_DB_URL` va `BACKUP_ENCRYPTION_PASSPHRASE` bo'lmasa qizil holatda tugaydi; yashirincha muvaffaqiyat deb ko'rsatmaydi.
