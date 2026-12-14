export const BUYER_APPEARANCE_COOKIE = "noma_buyer_appearance";
export type BuyerAppearance = "light" | "dark" | "auto";

export function parseBuyerAppearance(value?: string | null): BuyerAppearance {
  return value === "dark" || value === "auto" ? value : "light";
}

export function resolveBuyerTheme(appearance: BuyerAppearance, date = new Date()): "light" | "dark" {
  if (appearance !== "auto") return appearance;
  const hour = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tashkent", hour: "numeric", hourCycle: "h23",
  }).format(date));
  return hour >= 7 && hour < 19 ? "light" : "dark";
}
