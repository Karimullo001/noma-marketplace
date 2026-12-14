"use client";

import { useEffect, useRef, useState } from "react";
import { TransferLinks } from "@/components/shared/transfer-links";
import Link from "next/link";
import { CreditCard, RefreshCw } from "lucide-react";
import { buyerSubscriptionsPath } from "@/lib/commerce/buyer-access";
import { AI_OFFERS } from "@/lib/ai/offers";
import { V2_CONFIG } from "@/lib/config";
import { formatDateTashkent, formatPrice } from "@/lib/utils";
import { useLocale } from "@/components/shared/locale-provider";

type Payment = {
  id: string;
  plan: string;
  status: string;
  amount_uzs: number;
  reference_code: string;
  expires_at: string;
  reject_reason?: string;
};
type PaymentDetails = { cardNumber: string; holder: string; clickUrl?: string | null; paymeUrl?: string | null };
type Usage = {
  plan: string; remainingTrials: number; monthlyRemaining: number; packRemaining: number;
  periodEnd?: string; specialistDiscountAvailable: boolean; subsidyEnabled?: boolean;
};

const labels: Record<string, string> = {
  free: "Free", standard: "Standard", pro: "Pro", specialist: "Specialist",
  pack_20: "20 look", pack_50: "50 look",
};

const copy = {
  uz: { title: "Obunalar", free: "Bepul", plan: "Faol tarif", left: "Qolgan looklar", packs: "Qo‘shimcha paketlar", select: "Tanlash", pay: "Chekni yuborish", history: "To‘lovlar", refresh: "Yangilash", transfer: "Aniq summani o‘tkazing, izohga kodni yozing va chekni yuklang.", photo: "Rasmli qidiruv", discount: "1 xaridga −15%", more: "Aniqroq AI", monthly: "oy", valid: "Amal qiladi", coupon: "15% chegirma tayyor.", status: ["Chek kutilmoqda", "Tekshiruvda", "Tasdiqlandi", "Rad etildi", "Muddati tugagan"] },
  ru: { title: "Подписки", free: "Бесплатно", plan: "Активный тариф", left: "Остаток образов", packs: "Дополнительные пакеты", select: "Выбрать", pay: "Отправить чек", history: "Платежи", refresh: "Обновить", transfer: "Переведите точную сумму, укажите код в комментарии и загрузите чек.", photo: "Поиск по фото", discount: "−15% на 1 заказ", more: "Более точный ИИ", monthly: "мес.", valid: "Действует до", coupon: "Скидка 15% доступна.", status: ["Ожидает чек", "На проверке", "Подтверждено", "Отклонено", "Срок истёк"] },
  en: { title: "Subscriptions", free: "Free", plan: "Active plan", left: "Looks left", packs: "Look packs", select: "Select", pay: "Send receipt", history: "Payments", refresh: "Refresh", transfer: "Transfer the exact amount, add the reference and upload the receipt.", photo: "Photo search", discount: "15% off 1 order", more: "More accurate AI", monthly: "month", valid: "Valid until", coupon: "15% discount available.", status: ["Awaiting receipt", "In review", "Approved", "Rejected", "Expired"] },
} as const;

function displayStatus(payment: Payment, statuses: readonly string[]) {
  const status = payment.status;
  if (status === "pending") return statuses[Date.parse(payment.expires_at) <= Date.now() ? 4 : 0];
  if (status === "submitted" || status === "late_submitted") return statuses[1];
  if (status === "approved") return statuses[2];
  if (status === "rejected") return statuses[3];
  if (status === "expired") return statuses[4];
  return status;
}

export function BuyerSubscriptions({ signedIn, telegramApp = false, webPaymentAvailable }: { signedIn: boolean; webPaymentAvailable: boolean; telegramApp?: boolean }) {
  const { locale } = useLocale();
  const t = copy[locale];
  const [usage, setUsage] = useState<Usage>();
  const [history, setHistory] = useState<Payment[]>([]);
  const [destinations, setDestinations] = useState<Record<string, PaymentDetails | null>>({});
  const [selected, setSelected] = useState<Payment>();
  const details = selected ? destinations[selected.id] : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);

  async function refresh() {
    const response = await fetch("/api/xaridor/ai-subscriptions", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    setUsage(data.usage);
    setHistory(data.history);
    setSelected(previous => data.history.find((payment: Payment) => payment.id === previous?.id));
    setDestinations(data.destinations ?? {});
  }

  useEffect(() => {
    if (signedIn) void refresh().catch((err: Error) => setError(err.message));
  }, [signedIn]);

  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "So‘rovni bajarib bo‘lmadi.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function select(offer: string) {
    const response = await fetch("/api/xaridor/ai-subscriptions", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offer }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    setSelected(data.payment);
    setDestinations((previous) => ({ ...previous, [data.payment.id]: data.paymentDetails }));
    await refresh();
  }

  async function sendReceipt(form: FormData) {
    const response = await fetch("/api/xaridor/ai-subscriptions/receipt", { method: "POST", body: form });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    setSelected(undefined);
    await refresh();
  }

  const purchase = (offer: string) => telegramApp || !webPaymentAvailable ? null : signedIn ? (
    <button type="button" disabled={busy} onClick={() => void run(() => select(offer))}
      className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{t.select}</button>
  ) : (
    <Link href={`/xaridor/kirish?next=${encodeURIComponent(buyerSubscriptionsPath)}`}
      className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white">{t.select}</Link>
  );

  return (
    <section id="obunalar" className="scroll-mt-24 space-y-4 rounded-2xl border border-border bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-primary"><CreditCard className="h-5 w-5" />{t.title}</h2>
        {signedIn && <button type="button" onClick={() => void run(refresh)} disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs">
          <RefreshCw className="h-3.5 w-3.5" />{t.refresh}
        </button>}
      </div>
      {!telegramApp && !webPaymentAvailable && <p className="text-sm">{{
        uz: "Pullik AI obunalari hozircha mavjud emas.",
        ru: "Платные подписки на ИИ временно недоступны.",
        en: "Paid AI subscriptions are temporarily unavailable.",
      }[locale]}</p>}
      {telegramApp && <p className="text-sm">{{
        uz: "Telegram Stars orqali xarid hozircha ulanmagan.",
        ru: "Покупка за Telegram Stars пока недоступна.",
        en: "Purchases with Telegram Stars are currently unavailable.",
      }[locale]}</p>}
      {usage && (
        <div className="space-y-1 text-sm text-muted-foreground">
          <p>{t.plan} <strong className="text-primary">{labels[usage.plan]}</strong>{usage.periodEnd && ` · ${t.valid} ${formatDateTashkent(usage.periodEnd)}`}</p>
          <p>{t.left} <strong className="text-primary">{usage.remainingTrials + usage.monthlyRemaining + usage.packRemaining}</strong></p>
          {usage.specialistDiscountAvailable && <p>{t.coupon}</p>}
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <article className="space-y-1 rounded-xl border border-border p-3" data-tier="free">
          <h3 className="font-bold">Free</h3><p className="text-sm">{t.free} · {V2_CONFIG.aiFreeTrialLooks} look</p>
        </article>
        {AI_OFFERS.filter((offer) => offer.kind === "ai_plan").map((offer) => (
          <article key={offer.code} className="space-y-1 rounded-xl border border-border p-3" data-tier={offer.code}>
            <h3 className="font-bold">{labels[offer.code]}</h3>
            <p><strong className="font-bold">{formatPrice(offer.priceUzs)}</strong> / {t.monthly}</p>
            <p className="text-sm">{offer.looks} look</p>
            {offer.code !== "standard" && <p className="text-xs text-muted-foreground">{t.more} · {t.photo}</p>}
            {offer.code === "specialist" && usage?.subsidyEnabled && <p className="text-xs text-muted-foreground">{t.discount}</p>}
            {purchase(offer.code)}
          </article>
        ))}
      </div>
      <h3 className="border-t border-border pt-4 text-sm font-bold">{t.packs}</h3>
      {AI_OFFERS.filter((offer) => offer.kind === "look_pack").map((offer) => (
        <div key={offer.code} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm">
          <span>{offer.looks} look · {formatPrice(offer.priceUzs)}</span>{purchase(offer.code)}
        </div>
      ))}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {!telegramApp && selected?.status === "pending" && details && (
        <form key={selected.id} onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void run(() => sendReceipt(form));
        }} className="space-y-3 rounded-xl border border-border bg-muted/30 p-4 text-sm">
          <p>{t.transfer}</p>
          <p className="font-bold">{formatPrice(selected.amount_uzs)} · <code>{selected.reference_code}</code></p>
          <p><code>{details.cardNumber}</code> · {details.holder}</p>
          <TransferLinks clickUrl={details.clickUrl} paymeUrl={details.paymeUrl} />
          <button type="button" className="rounded-lg border border-border px-3 py-2 text-xs" onClick={() => void navigator.clipboard.writeText(details.cardNumber.replace(/\s/g, "")).catch(() => setError(details.cardNumber))}>{({ uz: "Kartani nusxalash", ru: "Скопировать номер карты", en: "Copy card number" })[locale]}</button>
          <input type="hidden" name="request_id" value={selected.id} />
          <input aria-label={t.pay} name="receipt" type="file" accept="application/pdf,image/jpeg,image/png" required className="block max-w-full text-xs" />
          <button type="submit" disabled={busy} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{t.pay}</button>
        </form>
      )}
      {!!history.length && (
        <div className="space-y-2">
          <h3 className="text-sm font-bold">{t.history}</h3>
          {history.map((payment) => (
            <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-xs">
              <span>{labels[payment.plan]} · {formatPrice(payment.amount_uzs)} · {payment.reference_code}</span>
              {payment.status === "pending" && destinations[payment.id] && Date.parse(payment.expires_at) > Date.now()
                ? <button type="button" onClick={() => setSelected(payment)} className="font-semibold text-primary underline">{t.status[0]}</button>
                : <span>{displayStatus(payment, t.status)}</span>}
              {payment.reject_reason && <p className="basis-full text-rose-800">{payment.reject_reason}</p>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
