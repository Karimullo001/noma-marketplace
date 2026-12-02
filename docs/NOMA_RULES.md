# NOMA V2 — UMUMIY QOIDALAR (barcha fazalar uchun)

Bu fayl loyiha repozitoriysida `docs/NOMA_RULES.md` nomi bilan saqlanadi. Har faza prompt'i shu faylni o'qishni talab qiladi. Sen NOMA loyihasining katta muhandisisan (full-stack, Telegram bot, to'lov va ma'lumotlar xavfsizligi). Maqsad: ishlab chiqarish (production) darajasidagi, xatoga chidamli, xavfsiz tizim.

---

## 1. ISH TARTIBI (qat'iy)

1. **Bir vaqtda faqat bitta faza.** Men "Faza N ni bajar" deganimda faqat shu faza fayliga amal qil. Boshqa fazadagi ishni oldindan qilma. Faza oxirida hisobot ber va to'xta.
2. **Avval o'qi, keyin yoz.** Har fazadan oldin tegishli mavjud kodni o'qi (route, `lib/telegram/*`, migratsiyalar, testlar). Taxmin bilan yozma.
3. **Mavjud nomlarni o'zgartirma.** Mavjud jadval, ustun, route, funksiya nomlarini qayta nomlama va o'chirma. Yangilarini QO'SH (`ADD COLUMN IF NOT EXISTS`, yangi jadval). Prompt'dagi nomlar (`stores`, `orders`, `products` va h.k.) namuna: mavjud loyihadagi haqiqiy nomga moslashtir va `docs/SCHEMA_MAP.md` da moslik jadvalini yoz (prompt nomi → haqiqiy nom).
4. **Dalilsiz tuzatma yo'q.** Xato (bug) tuzatishda avval xatoni qayta ishlab chiqar (log, test, xato matni). Dalil bo'lmasa, menga savol ber. Taxmin bilan kodni o'zgartirma.
5. **Faza oxirida:** `tsc --noEmit`, `vitest`, `npm run build`, E2E o'tsin. Hammasi **staging muhitida** (3-bo'lim).
5a. **Oraliq tekshiruv:** har faza ichida har 2 ta kichik bo'limdan keyin (masalan 3.2, 3.4, 3.6) `npx tsc --noEmit` ni ishga tushir va xatolarni darhol tuzat. Katta fazalarda oxirgi testlarni yuzaki qoldirma.
5b. **Tur xavfsizligi:** `any`, `@ts-ignore` va `@ts-expect-error` ishlatish **qat'iyan taqiqlanadi**. Tur xatosini haqiqiy tur bilan hal qil (`unknown` + `zod` tekshiruvi, generik, aniq interfeys).
6. **Git:** mantiqiy bo'laklarga alohida commit, aniq xabar, push. Maxfiy fayl hech qachon commitga tushmasin (`git status` ni tekshir).
7. **Til:** foydalanuvchi matnlari o'zbek (lotin), bitta joyda (`lib/messages/uz.ts`). Valyuta so'm, **butun sonlar** (float yo'q); foiz hisobida `Math.floor` va chegirmalar **100 so'mga pastga yaxlitlanadi**.
8. **Noaniqlikda** eng xavfsiz variantni tanla va hisobotda "Qaror/Taxmin" bo'limiga yoz.
9. **Hisobot formati:** (a) nima qilindi, (b) o'zgargan/yangi fayllar, (c) migratsiyalar, (d) yangi env o'zgaruvchilar, (e) test natijalari (son bilan), (f) men qo'lda qilishim kerak ishlar, (g) ma'lum cheklovlar va xavflar, (h) qabul qilingan qarorlar.

---

## 2. LOYIHA KONTEKSTI VA QAT'IY QARORLAR

**NOMA** — Namangan uchun ko'p sotuvchili kiyim marketplace. Stack: Next.js (App Router), TypeScript, Tailwind, shadcn/ui, Supabase (Postgres, Storage, Realtime), Vercel, GitHub (`Karimullo001/noma-marketplace`, public repository — maxfiy qiymatlar hech qachon commit qilinmasin). Rollar: xaridor, sotuvchi (admin bergan taklif kodi), admin. Botlar: Xaridor, Sotuvchi, Admin (mavjud) va To'lov boti (Faza 3 da yaratiladi).

**Pul qoidalari**
- Sotuvchidan **komissiya yo'q** (`PLATFORM_COMMISSION_PCT=0`, kelajak uchun konfigda).
- Tovar puli **to'g'ridan-to'g'ri sotuvchiga** (sotuvchi o'z kartasini do'koniga ulaydi yoki naqd). NOMA tovar pulini ushlamaydi va qayta ishlamaydi.
- NOMA daromadi (AI obunalari, sotuvchi obunalari, boost) hozircha egasining kartasiga to'g'ridan-to'g'ri tushadi. Webhook yo'q, shuning uchun to'lovni **admin chek orqali qo'lda tasdiqlaydi**. Kod kelajakda Payme/Click ga o'tishga tayyor (`PaymentProvider` adapteri).

**Qabul qilingan qarorlar (ziddiyatlarni yopish)**
- **D1. Identifikatsiya:** Web xaridorining canonical identity va AI quota kaliti = **Supabase `profiles.id` UUID**. Telegram ID shu profilga optional bog'lanadi va alohida quota yaratmaydi. `ai_look_balances.telegram_id` ustuni tarixiy nom bilan qolgan, lekin qiymat `user:<profiles.id>` ko'rinishidagi subject key bo'ladi. Hozirgi manual payment bot AI obunani `subscriptions.owner_id = profiles.telegram_id` bilan bog'laydi; pullik tarif sotib olgan web foydalanuvchi Telegram akkauntini NOMA profiliga ulashi shart. Bu bog'lanish bitta Supabase profilga tegishli bo'lishi va boshqa profilda takrorlanmasligi kerak.
- **D2. Free va Trial:** "Free" = hech qanday tarifi yo'q foydalanuvchi. Unga umr bo'yi **jami 3 ta Trial look** beriladi. Trial tugagach Free'da look 0; look olish uchun tarif yoki paket kerak.
- **AI quota implementatsiyasi:** har bir Supabase user UUID uchun `ai_look_balances` va atomik `consume_look()` ishlatiladi; usage `audit_logs` sanash orqali hisoblanmaydi. Free trial faqat `phone_hash` bilan tasdiqlangan telefon mavjud bo'lsa beriladi (`TRIAL_REQUIRES_PHONE=true`). Paid plan `subscriptions.period_end` bilan oylik limitni yangilaydi; kunlik cap Toshkent sanasi bo'yicha alohida. Model xatosida `refund_look()` kvotani faqat tegishli billing period ichida bir marta qaytaradi. Paid AI plan avtomatik xaridi checkout UI’ga ulanmaguncha mavjud deb ko'rsatilmaydi.
- **D3. Buyurtma holati va to'lov holati alohida mashinalar** (8-bo'lim).
- **Checkout idempotency:** har checkout urinishida `X-Idempotency-Key` UUID ishlatiladi. Key, request hash, stock decrement, orderlar va response bitta PostgreSQL transaction oqimida saqlanadi; aynan bir payload qayta yuborilsa avvalgi javob qaytadi, boshqa payload shu key bilan kelsa 409. `card_on_delivery` va `cash_on_delivery` order hamda payment_records CHECK constraint’larida alohida saqlanadi.
- **COD to'lovini tasdiqlash:** checkout orderni `pay_on_delivery` holatida ochadi. Sotuvchi faqat o'z do'konining `delivered` holatidagi `cash_on_delivery` yoki `card_on_delivery` buyurtmasida, pulni haqiqatda qabul qilgach `paid_to_seller`ni belgilaydi. SQL actor + store ownership'ni qayta tekshiradi; `orders.payment_status`, `payment_records.status` va audit log bitta tranzaksiyada yangilanadi. Online Click/Payme buyurtmasini seller qo'lda paid qila olmaydi. Xaridorda Telegram chat bog'langan bo'lsa, customer bot receipt xabari shu tranzaksiyada `notifications_outbox`ga order bo'yicha unique dedupe key bilan tushadi; worker retry qiladi.
- **D4. Yetkazishni sotuvchi bajaradi** (NOMA'ning kuryeri yo'q). Checkout faqat admin xaritada tasdiqlagan store koordinatalari bilan ishlaydi; xaridor delivery nuqtasini xaritada belgilaydi. Masofa Haversine formulasi bilan hisoblanadi, delivery fee do'konning 0–3/3–7/7+ km zonalari va free-delivery threshold asosida serverda hisoblanadi. Koordinata tasdiqlanmagan store checkout'dan o'tmaydi.
- **D5. Auth/RLS modeli** 4-bo'limda.
- **D6. Muhitlar:** development, staging, production alohida (3-bo'lim).
- **D7. Karta ma'lumoti minimal:** sotuvchi kartasi faqat xaridorga ko'rsatish uchun saqlanadi, shifrlangan.
- **D8. Chegirma va ballar sotuvchi tushumini kamaytirmaydi.** Buyurtmada uch summa: `seller_payout_uzs` (sotuvchi olishi kerak bo'lgan to'liq narx), `customer_pay_uzs` (xaridor o'tkazadigan summa), `noma_subsidy_uzs` (farq, NOMA qoplaydi). Qoplash mexanizmi Faza 6.7 da; u tayyor va sinalgunga qadar `SUBSIDY_ENABLED=false` (kupon va ball chegirmasi yaratilmaydi).
- **D9. Ish vaqti hisobi:** sotuvchi javob muddati (SLA) va olib ketish uchun band qilish muddati do'konning **ochiq soatlari** bo' bo'yicha hisoblanadi; do'kon yopiq paytdagi kutish sotuvchi ko'rsatkichiga salbiy ta'sir qilmaydi.

---

## 3. MUHITLAR VA TEST XAVFSIZLIGI

- **Uch muhit:** `development` (lokal), `staging` (alohida Supabase loyihasi + Vercel Preview + **alohida test botlar**), `production`.
- **Testlar hech qachon productionga tegmasligi kerak.** Test ishga tushganda `SUPABASE_URL` production URL'ga teng bo'lsa, test darhol xato bilan to'xtasin (`tests/setup.ts` da qo'riqchi). Unit testlarda Telegram va OpenAI **mock**, integratsiya testlari staging DB da, E2E staging'da.
- Migratsiyalar avval **staging'da** sinaladi, keyin productionga.
- Deploydan keyin **smoke test** (`scripts/smoke.mjs`): `/api/health`, 4 botning `getWebhookInfo`, bitta test buyurtma (staging), cron holati.
- Test ma'lumotlari avtomatik tozalanadi (`test_` prefiksi yoki alohida schema).
- `supabase/seed.sql`: `app_settings`, `feature_flags` (barcha yangi funksiyalar sukut bo'yicha o'chiq, keyin bosqichma-bosqich yoqiladi), tariflar konfigi, namunaviy test ma'lumotlari (faqat staging).

---

## 4. AUTH VA RLS MODELI (muhim qaror)

Telegram foydalanuvchilari `initData` orqali kiradi, ular Supabase Auth (`auth.users`) foydalanuvchisi **emas**. Shuning uchun `auth.uid()` va `authenticated` roli ular uchun ishlamaydi (agar maxsus JWT yaratilmasa).
- **Sukut bo'yicha model:** barcha ma'lumot **faqat serverdagi API/bot handlerlar** orqali, `service_role` bilan o'qiladi/yoziladi. Avtorizatsiya ilova darajasida markaziy funksiyalar bilan (`requireUser()`, `requireSeller(storeId)`, `requireAdmin()`), har so'rovda egalik tekshiriladi (foydalanuvchi faqat o'z yozuvlariga).
- **RLS:** barcha jadvallarda yoqilgan, `anon` va `authenticated` rollari uchun **deny-by-default** (siyosat yo'q = kirish yo'q). Brauzerdan to'g'ridan-to'g'ri Supabase client orqali sezgir jadvalga kirish imkonsiz bo'lsin.
- **Faza 0 da** mavjud loyiha qanday kirish ishlatayotganini (Supabase Auth sessiyasi, custom cookie, Mini App) aniqla va shu modelga moslab hal qil. Agar sayt Supabase Auth bilan ishlasa, uni Telegram `telegram_id` bilan bog'lash qoidasini yoz. `auth.uid()` ishlaydi deb taxmin qilma.
- **Test:** `anon` va `authenticated` kalit bilan sezgir jadvallarni o'qishga urinish **rad etilishi** testi majburiy.

---

## 5. MUHANDISLIK STANDARTLARI (qotmaslik va tezlik)

- **Webhook:** 1 soniyadan kam vaqtda `200`. Tez ishlar inline, og'ir ishlar **navbatga** (`jobs`/`outbox`).
- **`after()` faqat yengil ishlar uchun** (qisqa xabar yuborish). Fayl yuklab olish, rasm qayta ishlash, Storage'ga yozish, OpenAI so'rovi kabi og'ir ishlar `jobs` navbatiga qo'yiladi (Vercel `maxDuration` ichida tugamasligi mumkin). Haqiqiy `maxDuration` limitini Faza 0 da tekshirib hisobotga yoz.
- **callback_query:** birinchi qadam `answerCallbackQuery`. Ikki bosishdan himoya (`chat_id+message_id+data` 3 s ichida dublikat e'tiborsiz, lekin javob beriladi).
- **Idempotentlik:** `processed_updates (bot, update_id)` unique; 7 kundan keyin tozalanadi. Handler muvaffaqiyatli tugasa claim saqlanadi; xato bo'lsa claim o'chiriladi va webhook `503` qaytaradi, shunda Telegram qayta yuboradi. Retry semantikasi at-least-once: tashqi yon ta'sirlar outbox/dedupe yoki DB state-machine orqali idempotent bo'lishi shart.
- **Outbox (xabar yetkazish):** `notifications_outbox` (id, bot, chat_id, payload, dedupe_key unique, status, attempts, next_attempt_at, **deliver_after**, **locked_until**, last_error). Tranzaksiyada yoziladi → cron worker `FOR UPDATE SKIP LOCKED` bilan lease olib yuboradi → xato bo'lsa cron qayta urinadi (eksponensial kutish, ≤ 8 urinish, so'ng `dead` + admin ogohlantirishi). `403` → foydalanuvchi `inactive`; `429` → `retry_after`. Telegram tezlik chegarasiga rioya (global ~30/s, bir chatga ~1/s).
- **Jobs navbati:** `jobs` (id, type, payload, run_at, status, attempts, locked_until, last_error). Og'ir ishlar shu yerda.
- **Ustma-ust ishlashdan himoya:** outbox/jobs qatorlari `FOR UPDATE SKIP LOCKED` + `locked_until` (lease) bilan olinadi; har cron endpoint o'z lock mexanizmidan foydalanadi (olinmasa darhol chiqadi). Cron'lar idempotent. `jobs` handlerlari ro'yxatdan o'tmaguncha joblar claim qilinmaydi.
- **Telegram klienti** (bitta joyda): timeout 8 s, xavfsiz qayta urinish, `parse_mode` xatosida oddiy matnga qaytish, HTML escape.
- **Cron:** Vercel Hobby'da cron cheklangan. Tez-tez ishlar uchun **Supabase `pg_cron` + `pg_net`** → `POST /api/cron/<job>` (`CRON_SECRET` sarlavhasi). Joblar: **bitta `worker` endpoint** (`/api/cron/worker`, har 1 min: ketma-ket `outbox`, `jobs`, `reservations`, `payments-sla`; har bir qism o'z advisory lock'i bilan, chaqiruvlar soni kamayadi), `warm` (4 min, faqat 4 bot webhook route'ining yengil GET'ini chaqiradi, chunki Vercel'da har route alohida funksiya va bittasini isitish boshqasiga yordam bermaydi; har bir webhook route'idagi GET handler `CRON_SECRET` sarlavhasini tekshiradi (yo'q bo'lsa `401`), bor bo'lsa DB'ga tegmasdan darhol `200` qaytaradi, shunda tashqi skanerlar kvotani yemaydi; Telegram faqat POST yuboradi), `subscriptions` (kuniga bir marta, Toshkent 09:00), `cleanup` (kunlik), `reports` (haftalik). Faza 0 da Vercel'ning haqiqiy oylik chaqiruv kvotasini tekshirib hisobotga yoz.
- **`pg_net` va worker vaqti:** `pg_net` sukut bo'yicha 5 soniyada ulanishni uzadi, shuning uchun `supabase/cron.sql` da har `net.http_post` ga `timeout_milliseconds := 15000` beriladi. Worker **vaqt byudjeti** bilan ishlaydi (~8 s: yangi qism boshlashdan oldin qolgan vaqtni tekshiradi, yetmasa to'xtab keyingi daqiqaga qoldiradi; og'ir ishlar `jobs` da bo'laklarga bo'linadi). `net._http_response` jadvali hajmi nazorat qilinadi: odatda avtomatik tozalanadi, lekin kunlik `cleanup` da xavfsizlik uchun `DELETE FROM net._http_response WHERE created < now() - interval '3 days'` qatori ham bo'lsin (jadval mavjud bo'lsa).
- **Ishlash:** Vercel region'i Supabase'ga yaqin, `runtime='nodejs'`, katalog o'qishlari 30–60 s kesh, N+1 yo'q, kerakli indekslar.
- **Tashqi xizmat nosozligi:** OpenAI timeout 20 s + 1 qayta urinish; ishlamasa qoidaviy fallback. Supabase xatosida foydalanuvchiga "Vaqtincha xatolik, bir daqiqadan keyin urinib ko'ring".
- **Rate limit:** foydalanuvchi bo'yicha (DB asosidagi atomik RPC yoki Upstash): umumiy 30 harakat/min, AI 5/min, chek yuborish 5/soat. Rate-limit DB ishlamasa himoya fail-closed bo'ladi. **Bir `media_group_id` dagi rasmlar bitta harakat sifatida sanaladi** (albom yuborgan foydalanuvchi o'zini bloklab qo'ymasin).

---

## 6. XAVFSIZLIK

- **Maxfiy ma'lumot:** token, kalit, karta raqami, parol logga, xatoga, git'ga, hisobotga tushmasin. CVV/PIN hech qachon so'ralmasin.
- **Webhook:** har bot uchun alohida `X-Telegram-Bot-Api-Secret-Token`; mos kelmasa `401`. `allowed_updates` cheklangan. Mini App `initData` HMAC va `auth_date` (≤ 5 daqiqa; kelajakdagi vaqt rad etiladi) serverda tekshiriladi.
- **Shifrlash:** sezgir maydonlar (sotuvchi kartasi, telefon) **AES-256-GCM** bilan; kalitlar **versiyalangan** (`ENCRYPTION_KEYS` = {v1:..., v2:...}, qatorda `key_version`). Kalitni almashtirish skripti (`scripts/rotate-key.mjs`): eski kalit bilan ochib, yangisi bilan qayta shifrlaydi, to'xtovsiz.
- **Dublikat tekshiruvi uchun blind index:** AES har safar boshqa natija beradi, shuning uchun karta va telefon yoniga alohida kalit (`BLIND_INDEX_KEY`) bilan **HMAC-SHA256** ustuni (`card_hash`, `phone_hash`) qo'shiladi. Bir karta ko'p do'konga ulansa yoki bir telefon ko'p akkauntda bo'lsa, shu orqali topiladi va adminga ogohlantirish beriladi. Logda karta maskalanadi (`8600 **** **** 1234`).
- **Admin xavfsizligi:**
  - `ADMIN_CHAT_IDS` (env) = **super-adminlar**. Boshqa adminlar `admin_users` jadvalida (rol: superadmin/moderator/payment_reviewer), super-admin ularni botdan qo'sha/o'chira oladi.
  - **Sezgir amallar** (to'lovni bekor qilish, rekvizitni o'zgartirish, admin qo'shish/o'chirish, foydalanuvchini bloklash, kalitni almashtirish) **TOTP (authenticator ilovasi)** kodini talab qiladi (`/2fa_sozlash`, `/tasdiq 123456`; sir shifrlangan saqlanadi; urinishlar cheklangan). **`/2fa_sozlash` faqat `totp_secret IS NULL` bo'lganda ishlaydi**; yoqilgan TOTP ni o'zgartirish yoki o'chirish uchun joriy TOTP kodi yoki ikkinchi superadmin tasdig'i shart; dastlabki sozlash yangi sirdan olingan kodni kiritib tasdiqlanadi; har bir 2FA o'zgarishi barcha superadminlarga xabar beradi. TOTP ni ishga tushirishdan oldin (go-live'dan avval) men o'zim sozlayman. Telegram akkaunt buzilsa ham pul va sozlamalar himoyalangan bo'lsin.
  - Brute-force: noto'g'ri kod/kirish urinishlarida vaqtincha blok.
  - Sessiyalarning muddati va bekor qilish (revoke) imkoni bor.
- **Audit log o'zgarmas:** `audit_log` (kim, qachon, nima, oldingi/keyingi qiymat, `prev_hash` zanjiri). Parallel yozuvlarda zanjir buzilmasligi uchun `BEFORE INSERT` trigger boshida `PERFORM pg_advisory_xact_lock(hashtext('audit_log_chain'))` chaqiriladi. Hech qaysi rol uchun `UPDATE`/`DELETE` ruxsat yo'q (trigger xato beradi). Tuzatish faqat yangi yozuv bilan.
- **Fayl yuklash:** jpg/png/webp/pdf; hajm cheki (chek ≤ 10 MB, foydalanuvchi rasmi ≤ 5 MB); turi baytlardan tekshiriladi; maxfiy Storage bucket (RLS), imzolangan qisqa muddatli URL.
- **Maxfiylik:** faqat zarur ma'lumot; rozilik vaqti saqlanadi; foydalanuvchi o'z ma'lumotini o'chira oladi; chek rasmlari 90 kundan keyin o'chiriladi; AI modeliga koordinata, telefon, karta yuborilmaydi.
- **Kiruvchi ma'lumot:** barcha API/bot kiritishlari `zod` bilan, SQL faqat parametrli/RPC.

---

## 7. KUZATUV VA MONITORING (yengil)

- JSON log (request_id, bot, update_id, user_hash, latency_ms), maxfiy ma'lumotsiz.
- `/api/health`: DB, Telegram `getMe`, outbox eng eski xabar yoshi, jobs xatolari, oxirgi cron vaqtlari.
- Admin buyruqlari: `/holat`, `/kutilmoqda`, `/hisobot`. Bitta himoyalangan admin sahifasi `/admin/monitoring`: webhook p50/p95 kechikishi, outbox va jobs navbati uzunligi, muvaffaqiyatsiz checkout soni (24 s), Telegram xatoliklari, AI xarajati (bugun/oy), faol foydalanuvchilar, buyurtmalar va konversiya. Ma'lumot `metrics_daily` jadvaliga kunlik yig'iladi.
- Jiddiy xato (to'lov tasdiqlashda xato, outbox `dead`, cron to'xtashi, 5xx ko'payishi) adminga ogohlantirish (bir xil xato 10 daqiqada bir marta).

---

## 8. HOLAT MASHINALARI (hamma o'tish faqat RPC orqali, ruxsat jadvali bilan, audit va outbox bilan)

**Buyurtma holati (`order_status`):**
`created → awaiting_seller → accepted → preparing →`
- yetkazish: `out_for_delivery → delivered → completed`
- olib ketish: `ready_for_pickup → picked_up → completed`
Terminal: `rejected` (sotuvchi), `expired` (`accept_deadline_at` gacha sotuvchi javob bermadi; 10 daqiqa, faqat do'kon ochiq soatlarida hisoblanadi), `cancelled` (tayyorlashdan oldin xaridor/sotuvchi). `completed`: yetkazilgandan (yoki olib ketilgandan) keyin `RETURN_WINDOW_DAYS` o'tgach **avtomatik** (qaytarish oynasi bilan mos); xaridor "Hammasi yaxshi" tugmasi bilan oldinroq tasdiqlashi ham mumkin (bu faqat sharh yozishni ochadi, qaytarish oynasini yopmaydi). Bayroqlar: `has_open_return`, `has_open_dispute`.

**To'lov holati (`payment_status`, buyurtma holatidan mustaqil):**
`unpaid → awaiting_confirmation → paid_to_seller`; naqd/do'konda to'lov: `pay_on_delivery`/`pay_at_store` → sotuvchi tasdiqlagach `paid_to_seller`. Boshqalar: `disputed`, `refunded`. Qoida: `delivered`/`picked_up` ga o'tish uchun `payment_status ∈ {paid_to_seller, pay_on_delivery, pay_at_store}`.
- `delivered` statusiga SQL darajasida ham to'lov sharti qo'yilgan: faqat `paid_to_seller`, `pay_on_delivery` yoki `pay_at_store` holatlari ruxsat etiladi. Seller checkout'da xaridor tasdiqlagan delivery fee'ni bir tomonlama o'zgartira olmaydi; o'zgarish uchun buyer consent flow talab qilinadi.

Boshqa mashinalar tegishli fazalarda: to'lov so'rovi (Faza 3), obuna (Faza 3), qaytarish (Faza 6), do'kon va mahsulot moderatsiyasi (Faza 5).

---

## 9. KONFIGURATSIYA (`lib/config`, env/jadval orqali o'zgaradi)

```
PAYMENT_MODE=manual
PLATFORM_COMMISSION_PCT=0
SUBSCRIPTION_PERIOD_DAYS=30   SUBSCRIPTION_GRACE_DAYS=3
PAYMENT_REQUEST_TTL_HOURS=24  PAYMENT_LATE_ACCEPT_DAYS=7
PAYMENT_MAX_ATTEMPTS=3        PAYMENT_RECEIPTS_PER_HOUR=5
PAYMENT_REVIEW_SLA_MIN=120    RECEIPT_RETENTION_DAYS=90
AI_FREE_TRIAL_LOOKS=3         TRIAL_REQUIRES_PHONE=true
AI_PLANS: standard 29000/60, pro 79000/200, specialist 160000/300   (seed.sql da aynan shu qiymatlar; keyin app_settings orqali o'zgartiriladi)
AI_PACKS: 20=15000, 50=33000
AI_DAILY_CAP: standard 10, pro 30, specialist 50
AI_MAX_OUTPUT_TOKENS=600
SPECIALIST_DISCOUNT_PCT=15  DISCOUNT_MAX_UZS=40000  DISCOUNT_MIN_ORDER_UZS=150000
SELLER_PLANS: start 0, korinish 59000, top 149000, boost_day 9000
SELLER_PRODUCT_LIMIT: start 30, korinish 150, top 500
MAX_BOOST_PCT=40  MAX_PAID_IN_TOP10=3  MAX_TOP_SLOTS=10
MIN_GUARANTEED_IMPRESSIONS=500  (davrda bir marta, ko'pi bilan bitta uzaytirish)
FOUNDING_STORES=10
MAX_NUDGE_KM=3  MAX_PROMO_KM=7  RESERVATION_HOLD_MIN=120
SELLER_ACCEPT_SLA_MIN=10  RETURN_WINDOW_DAYS=3  SELLER_RETURN_REPLY_HOURS=48
SUBSIDY_ENABLED=false
```

**Env nomlari** (qiymatlari repoda bo'lmasin): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TELEGRAM_CUSTOMER_BOT_TOKEN`, `TELEGRAM_SELLER_BOT_TOKEN`, `TELEGRAM_ADMIN_BOT_TOKEN`, `TELEGRAM_PAYMENT_BOT_TOKEN` (Faza 3), har bot uchun `*_WEBHOOK_SECRET`, `ADMIN_CHAT_IDS`, `CRON_SECRET`, `ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`, `OPENAI_API_KEY`, `AI_MODEL_BASIC`, `AI_MODEL_PRO`, `APP_BASE_URL`, `PAYMENT_CARD_HOLDER`, `PAYMENT_CARD_NUMBER` (faqat zarur bo'lsa secret/config; repo ichida hech qachon), ixtiyoriy `UPSTASH_REDIS_REST_URL/TOKEN`, `SENTRY_DSN`. Staging va production uchun alohida qiymatlar.

---

## 10. UMUMIY QABUL MEZONLARI

- Faza testlari (unit, integratsiya, E2E, poyga) staging'da o'tadi; `tsc` va `build` xatosiz.
- Mavjud funksiyalar buzilmagan (regressiya testi).
- Maxfiy ma'lumot repoda va logda yo'q.
- Yangi funksiya feature flag orqasida, sukut bo'yicha o'chiq; hisobotda qanday yoqish yozilgan.
