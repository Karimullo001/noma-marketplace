"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { NomaLogoMark } from "@/components/shared/noma-logo";

const LAUNCH_KEY = "noma-buyer-logo-reveal-v1";
const REVEAL_DURATION_MS = 840;

export function NomaLaunchReveal() {
  const pathname = usePathname();
  const started = useRef(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!pathname || pathname === "/xaridor/tg" || pathname === "/xaridor/kirish" || started.current) return;
    started.current = true;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    try {
      if (window.sessionStorage.getItem(LAUNCH_KEY)) return;
      window.sessionStorage.setItem(LAUNCH_KEY, "1");
    } catch {
      // In restricted WebViews the component still plays once per mounted layout.
    }
    setVisible(true);
  }, [pathname]);

  useEffect(() => {
    if (!visible) return;
    const timeout = window.setTimeout(() => setVisible(false), REVEAL_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [visible]);

  if (!visible) return null;

  return (
    <div className="noma-launch-reveal" aria-hidden="true">
      <div className="noma-launch-lockup">
        <NomaLogoMark size={76} />
        <span>NOMA</span>
      </div>
    </div>
  );
}
