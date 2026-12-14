"use client";

import React, { useCallback, useRef, useState } from "react";
import { authenticateTelegramMiniApp } from "@/lib/telegram/mini-app-auth";
import { getTelegramMiniAppDestination } from "@/lib/telegram/mini-app-links";
import Script from "next/script";
import { Loader2, Sparkles, AlertCircle } from "lucide-react";
import { NomaLogo } from "@/components/shared/noma-logo";

export default function TelegramMiniAppBridgePage() {
  const initStartedRef = useRef(false);
  const [status, setStatus] = useState<"loading" | "authenticating" | "ready" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const initTelegramAuth = useCallback(async () => {
    // Check if Telegram WebApp script is loaded
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tg = typeof window !== "undefined" ? (window as any).Telegram?.WebApp : null;

    const destination = getTelegramMiniAppDestination("customer", window.location.search) ?? "/xaridor";
    if (!tg) {
      // Not opened inside Telegram: redirect directly to customer marketplace
      window.location.replace(destination);
      return;
    }

    try {
      tg.ready();
      tg.expand();

      const initData = tg.initData;

      if (!initData) {
        // Fallback for browser testing or no initData
        window.location.replace(destination);
        return;
      }

      setStatus("authenticating");

      const data = await authenticateTelegramMiniApp("/api/auth/telegram-webapp", initData);
      if (data.ok) {
        setStatus("ready");
        window.location.replace(destination);
      } else {
        setStatus("error");
        setErrorMessage(data.error || "Autentifikatsiyada xatolik yuz berdi");
      }
    } catch (err: unknown) {
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : "Xatolik yuz berdi");
    }
  }, []);

  const handleScriptReady = useCallback(() => {
    if (initStartedRef.current) return;
    initStartedRef.current = true;
    void initTelegramAuth();
  }, [initTelegramAuth]);

  return (
    <>
      <Script
        src="https://telegram.org/js/telegram-web-app.js"
        strategy="afterInteractive"
        onReady={handleScriptReady}
        onError={() => {
          setErrorMessage("Telegram ilovasi yuklanmadi. Qayta urinib ko‘ring.");
          setStatus("error");
        }}
      />

      <div className="noma-app-shell min-h-screen flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="max-w-sm w-full space-y-6">
          <div className="flex justify-center">
            <NomaLogo subtitle="Telegram Mini App" />
          </div>

          <div className="noma-glass-menu p-8 rounded-3xl space-y-4">
            {status === "loading" && (
              <div className="space-y-3">
                <Loader2 className="w-8 h-8 text-accent animate-spin mx-auto" />
                <p className="text-sm font-bold text-primary">NOMA do&apos;koni ochilmoqda...</p>
                <p className="text-xs text-muted-foreground">Telegram ilovasi sozlanmoqda</p>
              </div>
            )}

            {status === "authenticating" && (
              <div className="space-y-3">
                <Sparkles className="w-8 h-8 text-accent animate-pulse mx-auto" />
                <p className="text-sm font-bold text-primary">Mijoz hisobi tasdiqlanmoqda...</p>
                <p className="text-xs text-muted-foreground">Namangan do&apos;konlariga ulanish</p>
              </div>
            )}

            {status === "ready" && (
              <div className="space-y-3">
                <p className="text-sm font-bold text-emerald-600">Muvaffaqiyatli!</p>
                <p className="text-xs text-muted-foreground">Katalog ochilmoqda...</p>
              </div>
            )}

            {status === "error" && (
              <div className="space-y-3 text-rose-600">
                <AlertCircle className="w-8 h-8 mx-auto" />
                <p className="text-sm font-bold">Xatolik</p>
                <p className="text-xs text-muted-foreground">{errorMessage}</p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="noma-glass-prism mt-2 w-full py-2.5 px-4 rounded-xl text-white text-xs font-bold"
                >
                  Qayta urinish
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
