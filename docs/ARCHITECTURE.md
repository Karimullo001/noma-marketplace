# NOMA Marketplace — Arxitektura Hujjati

## 1. Umumiy ko'rinish
- **Stack:** Next.js 14 (App Router, `runtime = "nodejs"`), TypeScript (strict), Tailwind CSS, Supabase (PostgreSQL + Auth + Storage + Realtime), Telegram Bot API.
- **Deploy:** Vercel (`noma-marketplace-1.vercel.app`), GitHub (`Karimullo001/noma-marketplace`).

## 2. Botlar (3 ta mavjud + 1 ta Faza 3 da)
1. **Customer Bot (`@noma_marketbot`)**: `/api/telegram/customer/webhook` — Xaridor Mini App (`/xaridor/tg`), `/start`, `/buyurtmalar`, `/yordam`.
2. **Seller Bot (`@noma_sotuvchibot`)**: `/api/telegram/seller/webhook` — Sotuvchi Mini App (`/sotuvchi/tg`), `/start`, `/ombor`, `/yordam`, buyurtma holati callback'lari.
3. **Admin Bot (`@nomaadmin_bot`)**: `/api/telegram/admin/webhook` — Admin Mini App (`/admin/tg`), `/start`, `/statistika`, `/panel`, `/2fa_sozlash`, `/tasdiq`, do'kon moderatsiyasi.
4. *(Faza 3)* **Payment Bot**: `/api/telegram/payment/webhook` — chek qabul qilish va admin tasdiqlash oqimi.

## 3. Autentifikatsiya va Rollar
- **Web (Google OAuth / PKCE):** `/auth/callback` → Supabase Auth sessiyasi (cookie).
- **Telegram Mini App:** `initData` HMAC-SHA256 tekshiruvi (`/api/auth/telegram-webapp`, `/api/auth/telegram-seller-webapp`, `/api/auth/telegram-admin-webapp`) → `telegram_id` bo'yicha `profiles` bog'lanadi, server-side cookie sessiya o'rnatiladi.
- **Rollar:** `customer`, `seller`, `admin`. Admin huquqi serverda `ADMIN_EMAILS` va `ADMIN_CHAT_IDS` (+ `admin_users` jadvali) orqali tekshiriladi.
- **Markaziy avtorizatsiya (`lib/auth/guards.ts`):** `requireUser()`, `requireSeller()`, `requireAdmin()`, `requireRole()`.

## 4. Infratuzilma va Cheklovlar (Audit)
- **Vercel tarifi:** Hobby (standart): `maxDuration` limiti 10s (Hobby) / 60s (Pro); oylik funksiya chaqiruvlari kvotasi 100,000 invocations/oy (Hobby). Shu sababli `/api/cron/worker` 8 soniya vaqt byudjeti bilan ishlaydi va barcha og'ir ishlar `jobs` navbatiga qo'yiladi.
- **Vercel region:** `iad1` / `fra1` (Supabase regioniga yaqin qilib sozlanadi).
- **Supabase tarifi:** Free/Pro (kunlik backup Pro'da, Free'da qo'lda/GitHub Actions zaxira kerak); `pg_cron` va `pg_net` kengaytmalari `supabase/cron.sql` orqali yoqiladi.
- **Outbox & Jobs:** `notifications_outbox` (`FOR UPDATE SKIP LOCKED` + `locked_until` lease + `deliver_after`) va `jobs` navbati `/api/cron/worker` tomonidan har 1 daqiqada ishlanadi.
- **Webhook xavfsizligi:** Har bot uchun `X-Telegram-Bot-Api-Secret-Token` tekshiruvi va `processed_updates` idempotentligi.
