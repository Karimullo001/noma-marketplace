import { describe, expect, it } from "vitest";
import { getWeeklyRevenue } from "@/lib/commerce/weekly-revenue";

describe("admin chart data sent to the browser", () => {
  it("ships seven labeled Tashkent days across a month boundary", () => {
    const days = getWeeklyRevenue([
      { created_at: "2026-12-31T19:05:00Z", total_amount: 75, status: "delivered" },
      { created_at: "2026-12-31T18:59:00Z", total_amount: 40, status: "pending" },
      { created_at: "2026-12-31T19:05:00Z", total_amount: 10, status: "cancelled" },
    ], "en", new Date("2026-12-31T19:10:00Z"));
    expect(days).toHaveLength(7);
    expect(days.slice(-2)).toEqual([
      {key:"2026-12-31", label:"Thu", total:40},
      {key:"2027-01-01", label:"Fri", total:75},
    ]);
    expect(JSON.parse(JSON.stringify(days))).toEqual(days);
  });
});
