"use client";

import { Globe } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale } from "@/components/shared/locale-provider";
import type { Locale } from "@/lib/i18n";
import { telegramSelectionChanged } from "@/lib/telegram/haptics";

const languages = [
  { value: "uz", code: "UZ", label: "Oʻzbekcha" },
  { value: "ru", code: "RU", label: "Русский" },
  { value: "en", code: "EN", label: "English" },
] as const satisfies ReadonlyArray<{ value: Locale; code: string; label: string }>;

export function MobileLanguageSwitcher() {
  const { locale, setLocale, t } = useLocale();
  const router = useRouter();

  function selectLanguage(value: Locale) {
    if (value === locale) return;
    setLocale(value);
    telegramSelectionChanged();
    // Storefront headings and product sections read the language on the server.
    router.refresh();
  }

  return (
    <fieldset className="flex min-w-0 items-center justify-between gap-2 rounded-[1.2rem] border border-[#E3D6C6] bg-[#F6EFE5] py-0.5 pl-3 pr-0.5">
      <legend className="sr-only">{t("language")}</legend>
      <span aria-hidden="true" className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[#29483A]">
        <Globe className="h-4 w-4 shrink-0" />
        <span className="truncate">{t("language")}</span>
      </span>
      <div className="grid shrink-0 grid-cols-3 gap-0.5 rounded-2xl bg-[#FFFBF6] p-0.5">
        {languages.map(({ value, code, label }) => (
          <label key={value} className="relative block cursor-pointer">
            <input
              type="radio"
              name="noma-mobile-language"
              value={value}
              checked={locale === value}
              onChange={() => selectLanguage(value)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="grid h-11 min-w-11 place-items-center rounded-[.85rem] text-xs font-bold tracking-wide text-[#46564D] motion-safe:transition-colors peer-checked:bg-[#203E33] peer-checked:text-white peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-inset peer-focus-visible:ring-[#A96738]"
            >
              {code}
            </span>
            <span lang={value} className="sr-only">{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
