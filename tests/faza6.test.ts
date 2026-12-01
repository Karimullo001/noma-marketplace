import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  isReturnTransitionAllowed,
  isReturnWindowOpen,
  canReturnCategory,
  roundPromoPriceUzs,
} from "@/lib/returns/state-machine";
import { canUseSellerCredit, calculateOrderSplitUzs } from "@/lib/credits/subsidy";

describe("FAZA 6 Returns, Reviews Protection, Seller Credits & Subsidy", () => {
  it("enforces return state machine, 3-day return window, and hygiene category block", () => {
    expect(isReturnTransitionAllowed("requested", "approved")).toBe(true);
    expect(isReturnTransitionAllowed("requested", "refunded")).toBe(false);
    expect(isReturnTransitionAllowed("rejected", "escalated")).toBe(true);

    const delivered = new Date("2026-12-01T10:00:00Z");
    expect(isReturnWindowOpen(delivered, new Date("2026-12-03T10:00:00Z"))).toBe(true);
    expect(isReturnWindowOpen(delivered, new Date("2026-12-05T10:00:00Z"))).toBe(false);

    expect(canReturnCategory(false)).toBe(true);
    expect(canReturnCategory(true)).toBe(false);
    expect(roundPromoPriceUzs(199999, 15)).toBe(169900);
  });

  it("blocks pending_window credits from being used and preserves seller payout (D8)", () => {
    expect(canUseSellerCredit("pending_window")).toBe(false);
    expect(canUseSellerCredit("voided")).toBe(false);
    expect(canUseSellerCredit("accrued")).toBe(true);

    expect(
      calculateOrderSplitUzs({ sellerPayoutUzs: 200000, requestedDiscountUzs: 30000, subsidyEnabled: false })
    ).toEqual({
      sellerPayoutUzs: 200000,
      customerPayUzs: 200000,
      nomaSubsidyUzs: 0,
    });

    expect(
      calculateOrderSplitUzs({ sellerPayoutUzs: 200000, requestedDiscountUzs: 30050, subsidyEnabled: true })
    ).toEqual({
      sellerPayoutUzs: 200000,
      customerPayUzs: 170000,
      nomaSubsidyUzs: 30000,
    });
  });

  it("verifies FAZA 6 migration includes return_requests, hidden_due_to_return, seller_credits, and RLS", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261129000006_faza6_returns_reviews_subsidy.sql"),
      "utf-8"
    );
    expect(sql).toContain("transition_return");
    expect(sql).toContain("hidden_due_to_return");
    expect(sql).toContain("seller_credits");
    expect(sql).toContain("accrue_eligible_seller_credits");
    expect(sql).toContain("REVOKE ALL ON public.return_requests FROM anon, authenticated");
    expect(sql).toContain("REVOKE ALL ON public.seller_credits FROM anon, authenticated");
  });
});
