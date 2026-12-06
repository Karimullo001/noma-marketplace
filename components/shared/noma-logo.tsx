import React from "react";
import { APP_CONFIG } from "@/lib/config";

export function NomaLogoMark({
  size = 38,
  dark = false,
}: {
  size?: number;
  dark?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 38 38"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 noma-logo-mark"
      aria-hidden="true"
    >
      <rect
        className="noma-logo-tile"
        width="38"
        height="38"
        rx="11"
        fill={dark ? "#1A1820" : "#0F0E11"}
      />
      <path
        className="noma-logo-line"
        d="M11 27V11L19 20.5L27 11V27"
        stroke="#FAF8F5"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle className="noma-logo-dot" cx="19" cy="11.5" r="2.4" fill="#7C3AED" />
    </svg>
  );
}

export function NomaLogo({
  subtitle = "Moda Marketpleysi",
  dark = false,
}: {
  subtitle?: string;
  dark?: boolean;
}) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none" role="img" aria-label={`NOMA — ${subtitle}`}>
      <NomaLogoMark dark={dark} size={38} />
      <div className="flex flex-col leading-none">
        <span
          className={`noma-logo-name text-lg font-semibold tracking-normal ${
            dark ? "text-white" : "text-primary"
          }`}
        >
          {APP_CONFIG.brandName}
        </span>
        <span className="noma-logo-subtitle text-[11px] font-medium tracking-normal text-muted-foreground mt-1">
          {subtitle}
        </span>
      </div>
    </div>
  );
}
