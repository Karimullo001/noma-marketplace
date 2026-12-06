"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Home, ShoppingCart, Sparkles, LayoutGrid, User } from "lucide-react";
import { LocaleSwitcher } from "@/components/shared/locale-switcher";
import { useLocale } from "@/components/shared/locale-provider";
import { telegramSelectionChanged } from "@/lib/telegram/haptics";

export function MobileBottomNav({ cartCount = 0 }: { cartCount?: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useLocale();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [isNavigating, startNavigation] = useTransition();

  const tabs = [
    { href: "/xaridor", label: t("home"), Icon: Home, active: pathname === "/xaridor" },
    { href: "/xaridor/savat", label: t("cart"), Icon: ShoppingCart, active: pathname?.startsWith("/xaridor/savat") },
    { href: "/xaridor/ai-stilist", label: t("aiStylist"), Icon: Sparkles, active: pathname?.startsWith("/xaridor/ai-stilist"), ai: true },
    { href: "/xaridor/katalog", label: t("catalog"), Icon: LayoutGrid, active: pathname?.startsWith("/xaridor/katalog") },
    {
      href: "/xaridor/profil",
      label: t("profile"),
      Icon: User,
      active: ["/xaridor/profil", "/xaridor/buyurtmalar", "/xaridor/sevimlilar"].some(
        (path) => pathname?.startsWith(path)
      ),
    },
  ];

  function navigate(event: React.MouseEvent<HTMLAnchorElement>, href: string) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (isNavigating && pendingHref === href) {
      event.preventDefault();
      return;
    }
    // An exact same-path link may still need to clear active query filters.
    if (pathname === href) return;

    event.preventDefault();
    setPendingHref(href);
    startNavigation(() => router.push(href));
    telegramSelectionChanged();
  }

  return (
    <nav className="noma-glass-bottom-nav md:hidden bottom-0 inset-x-0 z-40 rounded-t-3xl px-3 pt-2 pb-2 flex flex-col gap-1">
      <div className="flex justify-end px-2"><LocaleSwitcher /></div>
      <div className="grid w-full grid-cols-5 items-stretch">
        {tabs.map(({ href, label, Icon, active, ai }) => {
          const pending = isNavigating && pendingHref === href;
          return (
            <Link
              key={href}
              href={href}
              onClick={(event) => navigate(event, href)}
              aria-current={active ? "page" : undefined}
              aria-busy={pending || undefined}
              className={`relative flex min-h-12 min-w-0 touch-manipulation select-none flex-col items-center justify-end gap-0.5 rounded-xl px-0.5 py-1 text-center transition-colors active:bg-violet-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-600 ${pending ? "bg-violet-100 text-violet-800" : active ? "text-[#0F172A]" : "text-slate-500 hover:text-[#0F172A]"}`}
            >
              <span className={ai
                ? `relative -mt-6 flex h-[52px] w-[52px] max-w-full items-center justify-center rounded-2xl shadow-lg ${active ? "bg-[#1E293B] text-amber-300" : "bg-[#0F172A] text-white"}`
                : "relative"}>
                <Icon aria-hidden="true" className={ai ? "h-6 w-6" : "h-5 w-5"} strokeWidth={active ? 2.4 : 1.8} />
                {href === "/xaridor/savat" && cartCount > 0 && (
                  <span
                    className="noma-counter-tick absolute -top-1.5 -right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0F172A] px-1 text-[9px] font-bold text-white"
                    key={cartCount}
                  >
                    {cartCount > 99 ? "99+" : cartCount}
                  </span>
                )}
              </span>
              <span className="w-full truncate text-[10px] font-semibold leading-4">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
