import type { Metadata } from "next";
import "./globals.css";
import { APP_CONFIG } from "@/lib/config";

export const metadata: Metadata = {
  title: `${APP_CONFIG.brandName} — ${APP_CONFIG.defaultCity} Moda Marketpleysi`,
  description: `${APP_CONFIG.defaultCity} shahridagi kiyim-kechak, poyabzal va aksessuar do'konlarining onlayn marketpleysi.`,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="uz">
      <body className="min-h-screen flex flex-col font-sans bg-background text-foreground antialiased selection:bg-accent/15 selection:text-accent">
        <svg
          aria-hidden="true"
          focusable="false"
          className="pointer-events-none absolute h-0 w-0 overflow-hidden"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <filter
              id="noma-glass-refraction"
              x="-18%"
              y="-18%"
              width="136%"
              height="136%"
              colorInterpolationFilters="sRGB"
            >
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.018 0.024"
                numOctaves="2"
                seed="8"
                result="noma-glass-noise"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="noma-glass-noise"
                scale="3.5"
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>
        </svg>
        {children}
      </body>
    </html>
  );
}
