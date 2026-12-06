"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { NomaLogoMark } from "@/components/shared/noma-logo";

interface MobileHomeTopbarProps {
  greetingPrefix: string;
  greetingName: string;
  welcomeText: string;
  notificationLabel: string;
}

export function MobileHomeTopbar({
  greetingPrefix,
  greetingName,
  welcomeText,
  notificationLabel,
}: MobileHomeTopbarProps) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let frame: number | null = null;

    const updateScrollState = () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = null;
        setScrolled(window.scrollY > 36);
      });
    };

    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });

    return () => {
      window.removeEventListener("scroll", updateScrollState);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <header className={`noma-mobile-storefront-header md:hidden ${scrolled ? "is-scrolled" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <NomaLogoMark dark size={44} />
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-slate-400">
              {greetingPrefix}, {greetingName}
            </p>
            <h1 className="text-lg font-semibold leading-tight text-[#0F172A]">
              {welcomeText}
            </h1>
          </div>
        </div>

        <Link
          href="/xaridor/buyurtmalar"
          aria-label={notificationLabel}
          className="noma-glass-control noma-tactile-nav-item flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#0F172A]"
        >
          <Bell className="h-5 w-5" />
        </Link>
      </div>
    </header>
  );
}
