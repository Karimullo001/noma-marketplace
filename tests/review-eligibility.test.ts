import { describe, expect, it } from "vitest";
import { isReviewEligible } from "@/lib/review-eligibility";

describe("review eligibility", () => {
  it("allows reviews only for products purchased in delivered orders", () => {
    expect(isReviewEligible("delivered", true)).toBe(true);
    expect(isReviewEligible("delivered", false)).toBe(false);
    expect(isReviewEligible("pending", true)).toBe(false);
    expect(isReviewEligible("cancelled", true)).toBe(false);
  });
});
