import React from "react";
import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { getLoginDestination } from "@/lib/auth/login-return";
import { getAuthProviderStatus } from "@/lib/config";
import { NomaLogo } from "@/components/shared/noma-logo";
import { OAuthButtons } from "@/components/shared/auth-oauth-buttons";
import { LocaleSwitcher } from "@/components/shared/locale-switcher";

export const dynamic = "force-dynamic";

const ERROR_MESSAGES: Record<string, { title: string; desc: string }> = {
  pkce_verifier_missing: {
    title: "Xavfsizlik kaliti (cookie) topilmadi",
    desc: "Google orqali kirish jarayoni boshqa brauzer oynasida boshlangan yoki cookie o'chirilgan. Iltimos, bitta oynada qaytadan kiring.",
  },
  code_expired: {
    title: "Kirish kodi eskirgan",
    desc: "Google taqdim etgan tasdiq kodi muddati tugagan. Iltimos, qaytadan Google orqali kiring.",
  },
  oauth_denied: {
    title: "Google ruxsati tasdiqlanmadi",
    desc: "Google akkauntiga kirish bekor qilindi yoki ruxsat berilmadi.",
  },
  missing_code: {
    title: "Tasdiq kodi yetib kelmadi",
    desc: "Google tizimidan avtorizatsiya kodi qaytmadi. Qaytadan urinib ko'ring.",
  },
  exchange_failed: {
    title: "Sessiyani tasdiqlashda xatolik",
    desc: "Google sessiyasi tasdiqlanmadi. Iltimos, qaytadan kiring.",
  },
  auth_failed: {
    title: "Avtorizatsiya amalga oshmadi",
    desc: "Tizimga kirishda xatolik yuz berdi. Qaytadan urinib ko'ring.",
  },
  suspended: {
    title: "Hisob bloklangan",
    desc: "Sizning sotuvchi hisobingiz ma'muriyat tomonidan vaqtincha bloklangan.",
  },
};

export default function SotuvchiKirishPage({
  searchParams,
}: {
  searchParams?: { next?: string; error?: string; desc?: string };
}) {
  const authStatus = getAuthProviderStatus();
  const errorInfo = searchParams?.error ? ERROR_MESSAGES[searchParams.error] : null;

  return (
    <div className="min-h-screen bg-background flex flex-col justify-center py-12 px-4">
      <div className="max-w-md w-full mx-auto space-y-6">
        <div className="text-center space-y-2">
          <Link href="/xaridor" className="inline-block">
            <NomaLogo subtitle="Sotuvchi Kabineti" />
          </Link>
          <div className="flex justify-center"><LocaleSwitcher /></div>
          <h1 className="text-2xl font-black text-primary">Sotuvchi sifatida kirish</h1>
          <p className="text-xs text-muted-foreground">
            Do&apos;koningizni boshqarish yoki yangi do&apos;kon ochishga ariza yuborish uchun hisobingizga kiring.
          </p>
        </div>

        {errorInfo && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-3 shadow-sm">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <strong className="font-bold block text-sm text-rose-950">{errorInfo.title}</strong>
              <p className="leading-relaxed text-rose-800">{searchParams?.desc || errorInfo.desc}</p>
            </div>
          </div>
        )}

        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-border shadow-sm space-y-5">
          <OAuthButtons
            nextPath={getLoginDestination(searchParams?.next, "sotuvchi")}
            googleEnabled={authStatus.google}
            appleEnabled={false}
            supabaseReady={authStatus.supabaseReady}
            allowApple={false}
          />

          <div className="p-3.5 rounded-2xl bg-muted/60 border border-border text-xs text-muted-foreground leading-relaxed">
            <strong className="text-primary block mb-1">Yangi sotuvchilar uchun tartib:</strong>
            1. Hisobingizga kiring.<br />
            2. Sotuvchi arizasini yuboring.<br />
            3. Admin bergan kodni kiriting va do&apos;koningizni oching.
          </div>
        </div>
      </div>
    </div>
  );
}
