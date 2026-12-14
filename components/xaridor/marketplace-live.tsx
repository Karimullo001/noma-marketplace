"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RealtimeRefresh } from "@/components/shared/realtime-listener";

export function MarketplaceLive() {
  const path = usePathname();
  const router = useRouter();
  const completed = useRef(false);
  useEffect(() => {
    const markComplete = () => { completed.current = true; };
    window.addEventListener("noma:checked-out", markComplete);
    return () => window.removeEventListener("noma:checked-out", markComplete);
  }, []);
  useEffect(() => {
    if (completed.current && path !== "/xaridor/buyurtma") {
      completed.current = false;
      router.refresh();
    }
  }, [path, router]);
  // Reserving stock triggers an update. Reloading the empty cart here would
  // redirect the buyer away from the checkout confirmation.
  if (path === "/xaridor/buyurtma") return null;
  return (
    <RealtimeRefresh
      channelName="marketplace-live-updates"
      subscriptions={[{ table: "products" }, { table: "product_variants" }, { table: "stores" }]}
    />
  );
}

export function useCartCount(initialCount: number) {
  const [count, setCount] = useState(initialCount);
  useEffect(() => setCount(initialCount), [initialCount]);
  useEffect(() => {
    const clear = () => setCount(0);
    window.addEventListener("noma:checked-out", clear);
    return () => window.removeEventListener("noma:checked-out", clear);
  }, []);
  return count;
}
