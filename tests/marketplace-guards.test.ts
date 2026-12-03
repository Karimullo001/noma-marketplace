import { describe, expect, it } from "vitest";
import { parseAdminChatIds } from "@/lib/telegram/config";
import { isPublicProductVisible, isPublicStoreVisible } from "@/lib/marketplace/visibility";
import { isValidCheckoutIdempotencyKey } from "@/lib/marketplace/checkout-idempotency";

describe("Telegram administrator allowlist", () => {
  it("uses the primary allowlist and ignores the legacy alias when both are set", () => {
    expect(parseAdminChatIds("111111, 222222,111111", "999999")).toEqual([
      "111111",
      "222222",
    ]);
  });

  it("falls back to the legacy variable only when the primary variable is blank", () => {
    expect(parseAdminChatIds("   ", "333333,444444")).toEqual(["333333", "444444"]);
  });

  it("does not contain hardcoded fallback administrator IDs", () => {
    expect(parseAdminChatIds(undefined, undefined)).toEqual([]);
    expect(parseAdminChatIds("", "")).toEqual([]);
  });
});

describe("Marketplace product visibility", () => {
  const approvedStore = {
    status: "active",
    verification_status: "approved",
  };

  it("publishes an active seller product when its store is approved, without product-level approval", () => {
    const product = {
      is_active: true,
      is_archived: false,
      hidden_due_to_reports: false,
      moderation_status: "pending",
    };

    expect(isPublicProductVisible(product, approvedStore)).toBe(true);
  });

  it("hides products while their store is awaiting approval", () => {
    expect(
      isPublicProductVisible(
        { is_active: true, is_archived: false, hidden_due_to_reports: false },
        { status: "active", verification_status: "pending" }
      )
    ).toBe(false);
  });

  it.each([
    {
      label: "inactive",
      product: { is_active: false, is_archived: false, hidden_due_to_reports: false },
    },
    {
      label: "archived",
      product: { is_active: true, is_archived: true, hidden_due_to_reports: false },
    },
    {
      label: "reported",
      product: { is_active: true, is_archived: false, hidden_due_to_reports: true },
    },
  ])("hides $label products", ({ product }) => {
    expect(isPublicProductVisible(product, approvedStore)).toBe(false);
  });

  it("hides products from suspended or unapproved stores", () => {
    expect(isPublicStoreVisible({ status: "suspended", verification_status: "approved" })).toBe(false);
    expect(isPublicStoreVisible({ status: "active", verification_status: "rejected" })).toBe(false);
  });
});

describe("Checkout idempotency key validation", () => {
  it("accepts a UUID and other stable opaque keys within bounds", () => {
    expect(isValidCheckoutIdempotencyKey("cfe3d938-86d1-4e30-9b58-6cc79a87b6d1")).toBe(true);
    expect(isValidCheckoutIdempotencyKey("order-attempt-2026-12-03")).toBe(true);
  });

  it("rejects missing, short, oversized or unsafe keys", () => {
    expect(isValidCheckoutIdempotencyKey(null)).toBe(false);
    expect(isValidCheckoutIdempotencyKey("")).toBe(false);
    expect(isValidCheckoutIdempotencyKey("short")).toBe(false);
    expect(isValidCheckoutIdempotencyKey("a".repeat(129))).toBe(false);
    expect(isValidCheckoutIdempotencyKey("valid-key-with spaces")).toBe(false);
  });
});
