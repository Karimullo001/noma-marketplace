"use client";

import React, { useEffect, useState, useTransition } from "react";
import { Languages } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale } from "@/components/shared/locale-provider";
import { parseLocale } from "@/lib/i18n";

const text = {
  uz: { title: "Ilova tili", description: "NOMA interfeysi tilini tanlang." },
  ru: { title: "Язык приложения", description: "Выберите язык интерфейса NOMA." },
  en: { title: "App language", description: "Choose the NOMA interface language." },
} as const;

export function BuyerLanguageSetting() {
  const router = useRouter();
  const { locale, setLocale } = useLocale();
  const [pending, startTransition] = useTransition();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const copy = text[locale];

  return (
    <label className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl border border-slate-200/70 bg-white p-4 text-left shadow-sm" aria-busy={pending || undefined}>
      <span className="flex min-w-0 items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-700">
          <Languages aria-hidden="true" className="h-5 w-5" />
        </span>
        <span>
          <span className="block text-sm font-semibold text-slate-900">{copy.title}</span>
          <span className="mt-0.5 block text-xs text-slate-600">{copy.description}</span>
        </span>
      </span>
      <select
        aria-label={copy.title}
        value={locale}
        disabled={!ready}
        onChange={(event) => {
          const next = parseLocale(event.target.value);
          if (next === locale) return;
          setLocale(next);
          startTransition(() => router.refresh());
        }}
        className="h-11 min-w-28 cursor-pointer rounded-xl disabled:cursor-wait border border-slate-300 bg-slate-50 px-3 text-sm font-medium text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-600"
      >
        <option value="uz" lang="uz">O‘zbekcha</option>
        <option value="ru" lang="ru">Русский</option>
        <option value="en" lang="en">English</option>
      </select>
    </label>
  );
}
