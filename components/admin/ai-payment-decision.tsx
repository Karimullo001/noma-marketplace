"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function AiPaymentDecision({ id }: { id: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inProgress = useRef(false);
  const router = useRouter();

  async function decide(event: FormEvent<HTMLFormElement>, action: "approve" | "reject") {
    event.preventDefault();
    if (inProgress.current) return;
    inProgress.current = true;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/admin/ai-payments", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, received: Number(form.get("amount")), reference: form.get("reference"), reason: form.get("reason") }),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Qaror saqlanmadi.");
    } finally {
      inProgress.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <form onSubmit={(event) => void decide(event, "approve")} className="flex flex-wrap gap-2">
        <input required name="reference" minLength={5} maxLength={64} aria-label="Bankdagi operatsiya raqami" placeholder="Bankdagi operatsiya raqami"
          className="rounded-lg border border-border px-3 py-2 text-sm" />
        <input type="number" name="amount" min="1" step="1" required aria-label="Kelib tushgan summa" placeholder="Kelib tushgan summa"
          className="rounded-lg border border-border px-3 py-2 text-sm" />
        <button type="submit" disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm text-white disabled:opacity-50">Tasdiqlash</button>
      </form>
      <form onSubmit={(event) => void decide(event, "reject")} className="flex flex-wrap gap-2">
        <input type="text" name="reason" minLength={3} maxLength={300} required aria-label="Rad etish sababi" placeholder="Rad etish sababi"
          className="rounded-lg border border-border px-3 py-2 text-sm" />
        <button type="submit" disabled={busy} className="rounded-lg border border-rose-300 px-3 py-2 text-sm text-rose-800 disabled:opacity-50">Rad etish</button>
      </form>
      {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
    </div>
  );
}
