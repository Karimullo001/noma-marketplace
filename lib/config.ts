export const APP_CONFIG = {
  brandName: process.env.NEXT_PUBLIC_APP_NAME || "NOMA",
  defaultCity: process.env.NEXT_PUBLIC_DEFAULT_CITY || "Namangan",
  supportedCities: ["Namangan"] as const, // Architecture supports adding more cities cleanly
  currency: process.env.NEXT_PUBLIC_CURRENCY || "UZS",
  timezone: process.env.NEXT_PUBLIC_TIMEZONE || "Asia/Tashkent",
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "http://localhost:3000"),
} as const;

const PRODUCTION_SUPABASE_PROJECT_REF = "yanwcmsmdwrfunxzvhwi";

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !url.startsWith("https://")) return false;

  // Preview deployments have historically inherited Production's Supabase
  // credentials. Fail closed until a distinct staging project is configured.
  const normalizedUrl = url.toLowerCase();
  const pointsAtProduction =
    normalizedUrl.includes(`${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`) ||
    normalizedUrl.includes(`${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.in`);
  if (process.env.VERCEL_ENV === "preview" && pointsAtProduction) return false;

  return true;
}

export function isServiceRoleConfigured(): boolean {
  return Boolean(isSupabaseConfigured() && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getAuthProviderStatus() {
  const supabaseReady = isSupabaseConfigured();
  const eskizReady = Boolean(process.env.ESKIZ_EMAIL && process.env.ESKIZ_PASSWORD);
  return {
    supabaseReady,
    google: supabaseReady && process.env.NEXT_PUBLIC_AUTH_GOOGLE_ENABLED === "true",
    apple: supabaseReady && process.env.NEXT_PUBLIC_AUTH_APPLE_ENABLED === "true",
    sms: supabaseReady && (process.env.NEXT_PUBLIC_AUTH_SMS_ENABLED === "true" || eskizReady),
    eskizConfigured: eskizReady,
  };
}

export function isTelegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && getAdminChatIds().length > 0);
}

export function isOpenAIConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.startsWith("sk-"));
}

export function getAdminChatIds(): string[] {
  const raw = process.env.ADMIN_CHAT_IDS || process.env.TELEGRAM_ADMIN_CHAT_ID || "";
  return raw.split(",").map((id) => id.trim()).filter(Boolean);
}

export function isAdminChatId(chatId?: string | number | null): boolean {
  if (!chatId) return false;
  const ids = getAdminChatIds();
  return ids.includes(chatId.toString().trim());
}

export function getSellerCodeExpiryHours(): number {
  const parsed = Number(process.env.SELLER_CODE_EXPIRY_HOURS || 24);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24;
}

export function getAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS || "";
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const admins = getAdminEmails();
  return admins.includes(email.trim().toLowerCase());
}

export const V2_CONFIG = {
  paymentMode: (process.env.PAYMENT_MODE || "manual") as "manual" | "payme" | "click",
  platformCommissionPct: Number(process.env.PLATFORM_COMMISSION_PCT || 0),
  subscriptionPeriodDays: 30,
  subscriptionGraceDays: 3,
  paymentRequestTtlHours: 24,
  paymentLateAcceptDays: 7,
  paymentMaxAttempts: 3,
  paymentReceiptsPerHour: 5,
  paymentReviewSlaMin: 120,
  receiptRetentionDays: 90,
  aiFreeTrialLooks: 3,
  trialRequiresPhone: process.env.TRIAL_REQUIRES_PHONE !== "false",
  aiPlans: {
    standard: { priceUzs: 29000, monthlyLimit: 60, dailyCap: 10 },
    pro: { priceUzs: 79000, monthlyLimit: 200, dailyCap: 30 },
    specialist: { priceUzs: 160000, monthlyLimit: 300, dailyCap: 50 },
  },
  aiPacks: {
    pack_20: { looks: 20, priceUzs: 15000 },
    pack_50: { looks: 50, priceUzs: 33000 },
  },
  aiMaxOutputTokens: 600,
  specialistDiscountPct: 15,
  discountMaxUzs: 40000,
  discountMinOrderUzs: 150000,
  sellerPlans: {
    start: { priceUzs: 0, productLimit: 30 },
    korinish: { priceUzs: 59000, productLimit: 150 },
    top: { priceUzs: 149000, productLimit: 500 },
    boost_day: { priceUzs: 9000, durationHours: 24 },
  },
  maxBoostPct: 40,
  maxPaidInTop10: 3,
  maxTopSlots: 10,
  minGuaranteedImpressions: 500,
  foundingStores: 10,
  maxNudgeKm: 3,
  maxPromoKm: 7,
  reservationHoldMin: 120,
  sellerAcceptSlaMin: 10,
  returnWindowDays: 3,
  sellerReturnReplyHours: 48,
  subsidyEnabled: process.env.SUBSIDY_ENABLED === "true",
} as const;
