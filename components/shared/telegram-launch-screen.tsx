import React from "react";
import { NomaLaunchLockup } from "@/components/shared/noma-launch-lockup";

export function TelegramLaunchScreen({ label }: { label: string }) {
  return (
    <div className="noma-telegram-launch min-h-screen grid place-items-center">
      <NomaLaunchLockup />
      <p role="status" className="sr-only">{label}</p>
    </div>
  );
}
