import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { addBusinessMinutes, validateWorkingHours, type WorkingHoursMap } from "@/lib/orders/business-hours";
import { calculateDistanceKm, calculateDeliveryFee, buildMapDeepLinks, shouldShowPickupNudge } from "@/lib/orders/geo";
import {
  isOrderTransitionAllowed,
  isPaymentTransitionAllowed,
  canDeliverOrPickup,
  generatePickupCode,
  requiresPickupPrepayment,
} from "@/lib/orders/state-machine";

describe("FAZA 2 Variants, State Machines, Business Hours & Geo", () => {
  const sampleHours: WorkingHoursMap = {
    mon: { open: "09:00", close: "19:00" },
    tue: { open: "09:00", close: "19:00" },
    wed: { open: "09:00", close: "19:00" },
    thu: { open: "09:00", close: "19:00" },
    fri: { open: "09:00", close: "19:00" },
    sat: { open: "09:00", close: "18:00" },
    sun: null,
  };

  it("validates working hours and rejects all-7-days closed", () => {
    expect(validateWorkingHours(sampleHours).valid).toBe(true);
    expect(validateWorkingHours({ sun: null, mon: null }).valid).toBe(false);
    expect(validateWorkingHours({ mon: { open: "19:00", close: "09:00" } }).valid).toBe(false);
  });

  it("calculates addBusinessMinutes strictly in Asia/Tashkent and throws on 7-day closed", () => {
    // 2026-12-01 10:00 Tashkent = 05:00 UTC (Tuesday)
    const insideHours = new Date("2026-12-01T05:00:00Z");
    const deadline1 = addBusinessMinutes(sampleHours, insideHours, 10);
    expect(deadline1.toISOString()).toBe("2026-12-01T05:10:00.000Z");

    // 2026-12-01 20:00 Tashkent = 15:00 UTC (after close 19:00) -> next day 09:10 Tashkent = 04:10 UTC
    const afterHours = new Date("2026-12-01T15:00:00Z");
    const deadline2 = addBusinessMinutes(sampleHours, afterHours, 10);
    expect(deadline2.toISOString()).toBe("2026-12-02T04:10:00.000Z");

    // All closed -> throws STORE_CLOSED_7_DAYS
    expect(() => addBusinessMinutes({}, insideHours, 10)).toThrow("STORE_CLOSED_7_DAYS");
  });

  it("calculates Haversine distance, delivery zones, max_delivery_km, and pickup nudge", () => {
    const dist = calculateDistanceKm(41.0011, 71.6681, 41.015, 71.68);
    expect(dist).toBeGreaterThan(0);
    expect(dist).toBeLessThan(5);

    expect(calculateDeliveryFee({ distanceKm: 2.4, maxDeliveryKm: 10, subtotalUzs: 100000 })).toEqual({
      deliverable: true,
      feeUzs: 10000,
    });
    expect(calculateDeliveryFee({ distanceKm: 5.0, maxDeliveryKm: 10, subtotalUzs: 100000 })).toEqual({
      deliverable: true,
      feeUzs: 15000,
    });
    expect(calculateDeliveryFee({ distanceKm: 12.0, maxDeliveryKm: 10, subtotalUzs: 100000 }).deliverable).toBe(false);
    expect(
      calculateDeliveryFee({ distanceKm: 5, maxDeliveryKm: 10, subtotalUzs: 300000, freeDeliveryOverUzs: 250000 })
        .feeUzs
    ).toBe(0);

    const links = buildMapDeepLinks(41.0011, 71.6681);
    expect(links.yandex).toContain("yandex.uz/maps");
    expect(links.google).toContain("google.com/maps");
    expect(links.twogis).toContain("2gis.uz");

    expect(
      shouldShowPickupNudge({ distanceKm: 2.4, storeLocationVerified: true, nudgeEnabled: true, alreadyDismissed: false })
    ).toBe(true);
    expect(
      shouldShowPickupNudge({ distanceKm: 4.5, storeLocationVerified: true, nudgeEnabled: true, alreadyDismissed: false })
    ).toBe(false);
  });

  it("enforces order & payment state machine transitions and no-show prepayment rule", () => {
    expect(isOrderTransitionAllowed("awaiting_seller", "accepted")).toBe(true);
    expect(isOrderTransitionAllowed("awaiting_seller", "delivered")).toBe(false);
    expect(isOrderTransitionAllowed("delivered", "completed")).toBe(true);
    expect(isOrderTransitionAllowed("completed", "cancelled")).toBe(false);

    expect(isPaymentTransitionAllowed("unpaid", "awaiting_confirmation")).toBe(true);
    expect(isPaymentTransitionAllowed("refunded", "paid_to_seller")).toBe(false);

    expect(canDeliverOrPickup("unpaid")).toBe(false);
    expect(canDeliverOrPickup("paid_to_seller")).toBe(true);
    expect(canDeliverOrPickup("pay_on_delivery")).toBe(true);

    expect(generatePickupCode()).toMatch(/^\d{4}$/);
    expect(requiresPickupPrepayment(2)).toBe(false);
    expect(requiresPickupPrepayment(3)).toBe(true);
  });

  it("verifies FAZA 2 migration has atomic FOR UPDATE reservation and Asia/Tashkent RPCs", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261129000002_faza2_variants_orders_geo.sql"),
      "utf-8"
    );
    expect(sql).toContain("reserve_variant");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("add_business_minutes");
    expect(sql).toContain("AT TIME ZONE 'Asia/Tashkent'");
    expect(sql).toContain("transition_order");
    expect(sql).toContain("transition_payment");
  });
});
