import type { Metadata } from "next";
import "./globals.css";
import { APP_CONFIG } from "@/lib/config";
import { LiquidGlassEnhancer } from "@/components/shared/liquid-glass-enhancer";
import { cookies } from "next/headers";
import { LocaleProvider } from "@/components/shared/locale-provider";
import { parseLocale } from "@/lib/i18n";

export const metadata: Metadata = {
  title: `${APP_CONFIG.brandName} — ${APP_CONFIG.defaultCity} Moda Marketpleysi`,
  description: `${APP_CONFIG.defaultCity} shahridagi kiyim-kechak, poyabzal va aksessuar do'konlarining onlayn marketpleysi.`,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = parseLocale(cookies().get("noma_locale")?.value);

  return (
    <html lang={locale}>
      <body className="min-h-screen flex flex-col font-sans bg-background text-foreground antialiased selection:bg-accent/15 selection:text-accent">
        <LocaleProvider initialLocale={locale}>
          <LiquidGlassEnhancer />
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
