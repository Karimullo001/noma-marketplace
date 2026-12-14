import React from "react";
import Link from "next/link";
import { Shield, ArrowUpRight } from "lucide-react";
import { NomaLogo } from "@/components/shared/noma-logo";
import { isBotConfigured, TELEGRAM_CONFIG } from "@/lib/telegram/config";
import { LocaleSwitcher } from "@/components/shared/locale-switcher";

export const dynamic = "force-dynamic";

export default function AdminKirishPage() {
  const botUsername = isBotConfigured("admin") ? TELEGRAM_CONFIG.adminBotUsername : "";
  return (
    <div className="min-h-screen bg-[#0F172A] text-white flex flex-col justify-center py-12 px-4">
      <div className="max-w-md w-full mx-auto space-y-6">
        <div className="flex justify-end"><LocaleSwitcher dark /></div>
        <div className="text-center space-y-3">
          <Link href="/xaridor" className="inline-block">
            <NomaLogo subtitle="Admin Boshqaruvi" dark />
          </Link>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-white/80 text-xs font-semibold">
            <Shield className="w-3.5 h-3.5" /> Telegram orqali xavfsiz kirish
          </div>
          <h1 className="text-2xl font-black">NOMA Admin</h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Admin paneliga ruxsat berilgan Telegram hisobi orqali kiring.
          </p>
        </div>
        <div className="rounded-3xl bg-white p-6 text-[#0F172A] space-y-4 shadow-xl">
          {botUsername ? (
            <>
              <p className="text-sm text-slate-600">
                Admin botni oching va <strong>Admin panelini ochish</strong> tugmasini bir marta bosing.
              </p>
              <a
                href={`https://t.me/${botUsername}`}
                className="w-full h-12 rounded-2xl bg-[#0F172A] text-white text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                Telegram Admin Bot <ArrowUpRight className="w-4 h-4" />
              </a>
            </>
          ) : (
            <p className="text-sm text-slate-600">Telegram orqali admin kirishi hozircha mavjud emas.</p>
          )}
          <p className="text-[11px] leading-relaxed text-slate-500">
            Boshqa Telegram hisoblari avtomatik ravishda rad etiladi. Parol yoki Google login ishlatilmaydi.
          </p>
        </div>
      </div>
    </div>
  );
}
