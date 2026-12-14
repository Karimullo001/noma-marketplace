"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatPrice } from "@/lib/utils";
import type { Order } from "@/types/database";
import { useLocale } from "@/components/shared/locale-provider";

const copy = {
  uz: ["Bank operatsiyasi raqami", "To‘lovni tekshiruvga yuborish", "Sotuvchi kirimni tekshirmoqda", "To‘lov tasdiqlandi", "Kirim topilmadi. Bank raqamini tekshiring.", "Kirimni tekshirish", "Bankdagi summa", "Kirimni tasdiqlash", "Kirim topilmadi", "Bank tarixidagi raqam va summani kiriting.", "Buyurtmani yangilab, qayta urinib ko‘ring."],
  ru: ["Номер операции банка", "Отправить на проверку", "Продавец проверяет перевод", "Оплата подтверждена", "Перевод не найден. Проверьте номер операции.", "Проверить поступление", "Сумма в банке", "Подтвердить поступление", "Не поступило", "Введите номер операции и сумму из выписки.", "Обновите заказ и повторите попытку."],
  en: ["Bank transaction ID", "Submit for verification", "Seller is checking the transfer", "Payment confirmed", "Transfer not found. Check the transaction ID.", "Check incoming transfer", "Amount received", "Confirm receipt", "No matching credit", "Enter the reference and amount from your bank statement.", "Refresh the order and try again."],
};

export function OrderTransfer({ order, seller = false, onChange }: {
  order: Pick<Order, "id" | "status" | "payment_status" | "payment_method" | "total_amount" | "transfer_claim">;
  seller?: boolean; onChange?: () => Promise<void>;
}) {
  const router = useRouter();
  const { locale } = useLocale();
  const t = copy[locale];
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const attempt = useRef<{ reference: string; amount: number; id: string }>();
  const claim = order.transfer_claim;
  if (seller && order.payment_method === "cash_on_delivery" && order.status === "delivered") {
    if (order.payment_status === "paid") return <p className="text-xs font-semibold">{t[3]}</p>;
    if (order.payment_status !== "unpaid") return null;
    const label = { uz: "Naqd pulni oldim", ru: "Наличные получены", en: "Confirm cash received" }[locale];
    return <div>
      <button type="button" disabled={busy} onClick={async () => {
        if (lock.current || !window.confirm(label + " · " + formatPrice(order.total_amount) + "?")) return;
        lock.current = true;
        setBusy(true);
        setError("");
        try {
          const res = await fetch(`/api/sotuvchi/orders/${order.id}`, {
            method: "PATCH", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "cash_received" }),
          });
          if (!res.ok) throw new Error(t[10]);
          if (onChange) await onChange();
          else router.refresh();
        } catch { setError(t[10]); }
        finally { lock.current = false; setBusy(false); }
      }} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white">{label} · {formatPrice(order.total_amount)}</button>
      {error && <p role="alert">{error}</p>}
    </div>;
  }
  if (order.payment_method !== "card_on_delivery" || !["accepted","preparing","ready","shipped","delivered"].includes(order.status)) return null;
  if (order.payment_status === "paid" || order.payment_status === "paid_to_seller") return <p className="text-xs font-semibold">{t[3]}</p>;
  if (seller && (!claim || order.payment_status !== "pending")) return null;
  if (!seller && order.payment_status === "pending") return <p role="status" className="text-xs">{t[2]} · {claim?.reference}</p>;
  if (!seller && order.payment_status !== "unpaid") return null;

  async function change(action: "submit" | "approve" | "reject") {
    if (lock.current) return;
    const ref = (action === "reject" ? claim?.reference : reference)?.trim().toUpperCase() ?? "";
    const value = action === "approve" ? Number(amount) : Number(order.total_amount);
    if (action === "approve" && (ref !== claim?.reference || value !== Number(order.total_amount))) {setError(t[9]); return;}
    if (!attempt.current || attempt.current.reference !== ref || attempt.current.amount !== value || attempt.current.id === claim?.id) {
      attempt.current = { reference: ref, amount: value, id: crypto.randomUUID() };
    }
    lock.current = true;
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/orders/${order.id}/transfer`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reference: ref, amount: value, claimId: action === "submit" ? attempt.current.id : claim?.id }),
      });
      if (!res.ok) throw new Error((await res.json()).error || t[10]);
      if (onChange) await onChange();
      else router.refresh();
    } catch (err) {setError(err instanceof Error ? err.message : t[10]);}
    finally {lock.current = false; setBusy(false);}
  }
  return <form className="space-y-2 rounded-xl border border-border p-3 text-left text-xs" onSubmit={(event) => {
    event.preventDefault(); void change(seller ? "approve" : "submit");
  }}>
    {seller && <p>{t[5]} · <strong>{formatPrice(order.total_amount)}</strong> · {claim?.reference}</p>}
    {!seller && claim?.state === "rejected" && <p role="status">{t[4]}</p>}
    <label className="block">{t[0]}
      <input required maxLength={64} minLength={5} pattern="[A-Za-z0-9\-]{5,64}" value={reference}
        onChange={(event) => setReference(event.target.value)} className="mt-1 block w-full rounded-lg border border-border px-2 py-2" />
    </label>
    {seller && <label className="block">{t[6]}
      <input required type="number" step="0.01" min="0.01" value={amount} onChange={(event) => setAmount(event.target.value)}
        className="mt-1 block w-full rounded-lg border border-border px-2 py-2" />
    </label>}
    <button type="submit" disabled={busy} className="rounded-lg bg-primary px-3 py-2 font-semibold text-white">{seller ? t[7] : t[1]}</button>
    {seller && <button type="button" disabled={busy} onClick={() => void change("reject")} className="ml-2 rounded-lg border border-border px-3 py-2">{t[8]}</button>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
