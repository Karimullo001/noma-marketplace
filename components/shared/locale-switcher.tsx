"use client";

import React from "react";
import { Languages } from "lucide-react";
import { useLocale } from "@/components/shared/locale-provider";
import type { Locale } from "@/lib/i18n";

export function LocaleSwitcher({ dark = false }: { dark?: boolean }) {
  const { locale, setLocale, t } = useLocale();

  return (
    <label className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold ${dark ? "text-white/80 bg-white/10 border border-white/10" : "text-primary bg-white/70 border border-border"}`}>
      <Languages className="w-3.5 h-3.5" aria-hidden="true" />
      <span className="sr-only">{t("language")}</span>
      <select
        aria-label={t("language")}
        value={locale}
        onChange={(event) => setLocale(event.target.value as Locale)}
        className="bg-transparent outline-none cursor-pointer"
      >
        <option value="uz">UZ</option>
        <option value="ru">RU</option>
        <option value="en">EN</option>
      </select>
    </label>
  );
}
