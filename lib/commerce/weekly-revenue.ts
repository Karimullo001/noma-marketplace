import type { Locale } from "@/lib/i18n";
import type { Order } from "@/types/database";

export interface RevenueDay {
  key: string;
  label: string;
  total: number;
}

const zone = "Asia/Tashkent";
const dateParts = new Intl.DateTimeFormat("en", {
  timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
});

function localDateKey(date: Date) {
  const parts = dateParts.formatToParts(date);
  return ["year", "month", "day"].map((key) => parts.find((part) => part.type === key)?.value).join("-");
}

export function getWeeklyRevenue(
  orders: Pick<Order, "created_at" | "total_amount" | "status">[],
  locale: Locale,
  asOf = new Date(),
): RevenueDay[] {
  const end = new Date(localDateKey(asOf) + "T12:00:00Z");
  const weekday = new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: "short" });
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(end);
    date.setUTCDate(end.getUTCDate() - 6 + index);
    return { key: date.toISOString().slice(0, 10), label: weekday.format(date), total: 0 };
  });
  const byDate = new Map(days.map((day) => [day.key, day]));
  for (const order of orders) {
    if (order.status === "cancelled" || order.status === "rejected") continue;
    const timestamp = Date.parse(order.created_at);
    if (!Number.isFinite(timestamp)) continue;
    const day = byDate.get(localDateKey(new Date(timestamp)));
    if (day) day.total += Number(order.total_amount) || 0;
  }
  return days;
}
