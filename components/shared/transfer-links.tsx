"use client";

import { useLocale } from "@/components/shared/locale-provider";

const labels = {
  uz: ["Click havolasi", "Payme havolasi", "Shu karta uchun ilovada yaratilgan, qayta ishlatiladigan havola (ixtiyoriy).", "To‘lov ilovasini tanlang", "Boshqa ilova uchun karta raqamini nusxalang."],
  en: ["Click link", "Payme link", "Optional reusable recipient link issued by the app for this card.", "Choose a payment app", "Copy the card number to use another app."],
  ru: ["Ссылка Click", "Ссылка Payme", "Необязательная многоразовая ссылка приложения для этой карты.", "Выберите приложение", "Для другого приложения скопируйте номер карты."],
};

export function RecipientLinkFields({ clickUrl, paymeUrl, onClickUrl, onPaymeUrl }: {
  clickUrl: string; paymeUrl: string; onClickUrl: (url: string) => void; onPaymeUrl: (url: string) => void;
}) {
  const { locale } = useLocale();
  const t = labels[locale];
  return <div className="space-y-2 text-xs">
    <p>{t[2]}</p>
    <div className="grid gap-2 sm:grid-cols-2">
      {([["Click", clickUrl, onClickUrl], ["Payme", paymeUrl, onPaymeUrl]] as const).map(([name, value, change], i) =>
        <label key={name} className="block">{t[i]}
          <input type="url" value={value} maxLength={200} onChange={(event) => change(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-border p-2" placeholder="https://" />
        </label>)}
    </div>
  </div>;
}

export function TransferLinks({ clickUrl, paymeUrl }: { clickUrl?: string | null; paymeUrl?: string | null }) {
  const { locale } = useLocale();
  const t = labels[locale];
  return <div className="space-y-2 text-xs">
    <p>{t[3]}</p><div className="flex flex-wrap gap-2">
      {([["Click", clickUrl], ["Payme", paymeUrl]] as const).map(([name, href]) =>
        <a key={name} href={href || (name === "Click" ? "https://my.click.uz/" : "https://payme.uz/")} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
          onClick={(event) => {
            const app = (window as Window & { Telegram?: { WebApp?: { initData?: string; openLink?: (url: string) => void } } }).Telegram?.WebApp;
            if (app?.initData && app.openLink) {
              try {
                app.openLink(event.currentTarget.href);
                event.preventDefault();
              } catch { /* Older Telegram clients use the anchor. */ }
            }
          }}
          className="rounded-lg border border-border bg-white px-3 py-2 font-semibold text-slate-900">{name}{!href && ({uz: " · qo‘lda", en: " · manual", ru: " · вручную"})[locale]}</a>)}
    </div>
    <p>{t[4]}</p>
  </div>;
}
