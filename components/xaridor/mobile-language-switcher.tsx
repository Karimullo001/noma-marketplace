"use client";

import { useId, useRef, useState } from "react";
import { Check, ChevronUp, Globe, X } from "lucide-react";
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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const dialogId = useId();
  const titleId = useId();
  const active = languages.find(({ value }) => value === locale) ?? languages[0];

  function openPicker() {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    setIsOpen(true);
    dialog.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  }

  function selectLanguage(value: Locale) {
    dialogRef.current?.close();
    if (value === locale) return;
    setLocale(value);
    telegramSelectionChanged();
    // Storefront headings and product sections read the language on the server.
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        aria-label={`${t("language")}: ${active.label}`}
        aria-haspopup="dialog"
        aria-controls={dialogId}
        aria-expanded={isOpen}
        onClick={openPicker}
        className="noma-frosted-language-trigger inline-flex h-8 items-center gap-1.5 rounded-full border border-[#d4d8d3] bg-[#fafaf6] px-2.5 text-[11px] font-bold tracking-wide text-[#20302a] shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#31594d]"
      >
        <Globe aria-hidden="true" className="h-3.5 w-3.5" />
        {active.code}
        <ChevronUp aria-hidden="true" className="h-3 w-3" />
      </button>

      <dialog
        id={dialogId}
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={() => setIsOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialogRef.current?.close();
        }}
        className="noma-frosted-language-dialog fixed inset-auto m-0 w-[calc(100%_-_1.25rem)] max-w-64 overflow-y-auto overscroll-contain rounded-[1.25rem] border border-[#d4d8d3] bg-[#fafaf6] p-0 text-[#20302a] shadow-xl backdrop:bg-black/25"
      >
        <div className="p-2.5">
          <div className="flex items-center justify-between gap-2 pb-1 pl-2.5">
            <h2 id={titleId} className="text-sm font-bold">{t("language")}</h2>
            <button
              type="button"
              aria-label={t("close")}
              onClick={() => dialogRef.current?.close()}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#37453e] hover:bg-[#edf0eb] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#31594d]"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-1">
            {languages.map(({ value, code, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={value === locale}
                onClick={() => selectLanguage(value)}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm font-semibold text-[#20302a] hover:bg-[#edf0eb] aria-pressed:bg-[#dde8df] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#31594d]"
              >
                <span aria-hidden="true" className="w-8 text-xs font-bold tracking-wide text-[#43574e]">{code}</span>
                <span lang={value} className="flex-1">{label}</span>
                {value === locale && <Check aria-hidden="true" className="h-4 w-4" />}
              </button>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
