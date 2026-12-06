"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface MobileFilterSheetProps {
  open: boolean;
  closeHref: string;
  children: React.ReactNode;
}

export function MobileFilterSheet({
  open,
  closeHref,
  children,
}: MobileFilterSheetProps) {
  const router = useRouter();
  const [isMobile, setIsMobile] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const startYRef = useRef<number | null>(null);
  const currentDeltaRef = useRef(0);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!open || !isMobile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") router.push(closeHref);
    };
    panelRef.current?.style.setProperty("transform", "translate3d(-50%, 0, 0)");
    panelRef.current?.style.removeProperty("transition");
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isMobile, closeHref, router]);

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    startYRef.current = touch.clientY;
    currentDeltaRef.current = 0;
    if (panelRef.current) panelRef.current.style.transition = "none";
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const startY = startYRef.current;
    const touch = event.touches[0];
    const panel = panelRef.current;
    if (startY === null || !touch || !panel) return;

    const delta = Math.max(0, touch.clientY - startY);
    currentDeltaRef.current = delta;
    panel.style.transform = `translate3d(-50%, ${delta}px, 0)`;
  };

  const handleTouchEnd = () => {
    const panel = panelRef.current;
    const shouldClose = currentDeltaRef.current > 112;
    startYRef.current = null;
    currentDeltaRef.current = 0;

    if (!panel) return;
    panel.style.transition = "transform 220ms cubic-bezier(.2,.75,.2,1)";
    if (shouldClose) {
      panel.style.transform = "translate3d(-50%, 100%, 0)";
      router.push(closeHref);
    } else {
      panel.style.transform = "translate3d(-50%, 0, 0)";
    }
  };

  return (
    <>
      {open && (
        <Link
          href={closeHref}
          aria-label="Filtrlarni yopish"
          className="noma-mobile-filter-sheet-backdrop lg:hidden"
          tabIndex={0}
        />
      )}

      <div className={open ? "noma-mobile-filter-sheet is-open lg:contents" : "noma-mobile-filter-sheet lg:contents"}>
        <section
          ref={panelRef}
          className="noma-mobile-filter-sheet-panel lg:contents"
          role={open && isMobile ? "dialog" : undefined}
          aria-modal={open && isMobile ? true : undefined}
          aria-label={open && isMobile ? "Katalog filtrlari" : undefined}
        >
          {open && (
            <div
              className="noma-mobile-filter-sheet-grabber lg:hidden"
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onTouchCancel={handleTouchEnd}
              aria-hidden="true"
            >
              <span />
            </div>
          )}
          {children}
        </section>
      </div>
    </>
  );
}
