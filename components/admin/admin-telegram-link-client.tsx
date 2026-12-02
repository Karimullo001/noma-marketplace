"use client";

import { useEffect, useState } from "react";

type TelegramLinkState = {
  linked: boolean;
  telegramUsername?: string | null;
  botUsername?: string;
  code?: string;
  deepLink?: string;
  expiresAt?: string;
  error?: string;
};

export function AdminTelegramLinkClient() {
  const [state, setState] = useState<TelegramLinkState | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadStatus() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/telegram-link", { cache: "no-store" });
      const data = (await response.json()) as TelegramLinkState;
      if (!response.ok) throw new Error(data.error || "Holatni yuklab bo'lmadi.");
      setState(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Server bilan bog'lanishda xatolik.");
    } finally {
      setLoading(false);
    }
  }

  async function generateCode() {
    setGenerating(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/telegram-link", { method: "POST" });
      const data = (await response.json()) as TelegramLinkState;
      if (!response.ok) throw new Error(data.error || "Ulash kodi yaratilmadi.");
      setState({ ...data, linked: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Server bilan bog'lanishda xatolik.");
    } finally {
      setGenerating(false);
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  return (
    <section className="max-w-3xl rounded-2xl border border-border bg-card p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Admin Telegram akkaunti</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Admin Mini App va to'lovlarni 2FA orqali tasdiqlash uchun Telegram akkauntingizni ulang.
          </p>
        </div>
        <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">
          10 daqiqalik kod
        </span>
      </div>

      {loading ? (
        <p className="mt-6 text-sm text-muted-foreground">Ulanish holati tekshirilmoqda...</p>
      ) : state?.linked ? (
        <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <p className="font-semibold">Telegram akkaunti ulangan.</p>
          {state.telegramUsername ? <p className="mt-1">@{state.telegramUsername}</p> : null}
          <p className="mt-2">
            Keyingi qadam: admin botda <code>/2fa_sozlash</code> buyrug'i orqali 2FA ni yoqing,
            so'ng <code>/tasdiq 123456</code> bilan sessiyani tasdiqlang.
          </p>
        </div>
      ) : state?.deepLink ? (
        <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
          <p className="font-semibold">Bir martalik ulash kodi tayyor.</p>
          <p className="mt-1">Havolani ochib, admin botga yuboring. Kod 10 daqiqadan keyin bekor bo'ladi.</p>
          <p className="mt-3 break-all rounded-lg bg-white p-3 font-mono text-xs">{state.code}</p>
          <a
            href={state.deepLink}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex rounded-xl bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800"
          >
            @{state.botUsername || "admin bot"} ni ochish
          </a>
          {state.expiresAt ? (
            <p className="mt-3 text-xs text-blue-800">
              Amal qilish muddati: {new Date(state.expiresAt).toLocaleString("uz-UZ", { timeZone: "Asia/Tashkent" })}
            </p>
          ) : null}
          <button type="button" onClick={() => void loadStatus()} className="mt-4 block text-xs underline">
            Ulanish holatini qayta tekshirish
          </button>
        </div>
      ) : (
        <div className="mt-6">
          <p className="text-sm text-muted-foreground">
            Telegram hali ulanmagan. Avval kod yarating, so'ng havoladan admin botga o'ting.
          </p>
          <button
            type="button"
            disabled={generating}
            onClick={() => void generateCode()}
            className="mt-4 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60"
          >
            {generating ? "Kod yaratilmoqda..." : "Telegram ulash kodini yaratish"}
          </button>
        </div>
      )}

      {error ? <p role="alert" className="mt-4 text-sm text-red-600">{error}</p> : null}
      <p className="mt-6 text-xs text-muted-foreground">
        Xavfsizlik: kod faqat bir marta ishlaydi, serverda uning hash qiymati saqlanadi.
        Admin allow-list va 2FA talab qilinmasdan payment tasdiqlanmaydi.
      </p>
    </section>
  );
}
