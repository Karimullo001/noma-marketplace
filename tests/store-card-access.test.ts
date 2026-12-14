import { describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ admin: vi.fn(), decode: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabaseClient: m.admin }));
vi.mock("@/lib/payments/store-card", () => ({ decryptStorePaymentCard: m.decode }));

import { canReadOrderCard, everyCheckoutStoreAcceptsCard, readCustomerOrderCards, readSellerStoreCard } from "@/lib/payments/store-card-access";

const order = { id: "order", customer_id: "buyer", store_id: "store", status: "accepted", payment_method: "card_on_delivery", payment_status: "unpaid" };

describe("server-side payout access", () => {
  it("gates card details to this buyer's accepted, unpaid card order", () => {
    expect(canReadOrderCard(order, "buyer")).toBe(true);
    expect(canReadOrderCard(order, "other")).toBe(false);
    for (const status of ["pending", "cancelled", "rejected", "unknown"]) {
      expect(canReadOrderCard({ ...order, status }, "buyer")).toBe(false);
    }
    for (const payment_status of ["paid", "paid_to_seller", "refunded"]) {
      expect(canReadOrderCard({ ...order, payment_status }, "buyer")).toBe(false);
    }
    expect(canReadOrderCard({ ...order, payment_method: "cash_on_delivery" }, "buyer")).toBe(false);
  });

  it("does not query stores when a privileged recheck finds no eligible own order", async () => {
    const orders = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockResolvedValue({ data: [{ ...order, customer_id: "other" }], error: null }) };
    const from = vi.fn().mockReturnValue(orders);
    m.admin.mockReturnValue({ from });
    expect((await readCustomerOrderCards("buyer", ["order"])).size).toBe(0);
    expect(orders.eq).toHaveBeenCalledWith("customer_id", "buyer");
    expect(from.mock.calls).toEqual([["orders"]]);
  });

  it("scopes a seller's privileged read to both seller and store", async () => {
    const stores = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
    m.admin.mockReturnValue({ from: () => stores });
    expect(await readSellerStoreCard("seller", "store")).toBeNull();
    expect(stores.eq.mock.calls).toEqual([["seller_id", "seller"], ["id", "store"]]);
  });

  it("does not offer card payment if one store is missing, and deduplicates store IDs", async () => {
    const stores = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockResolvedValue({ data: [{ id: "store", card_encrypted: "synthetic", card_key_version: "test" }], error: null }) };
    m.admin.mockReturnValue({ from: () => stores });
    expect(await everyCheckoutStoreAcceptsCard(["store", "second"])).toBe(false);
    expect(await everyCheckoutStoreAcceptsCard(["store", "store"])).toBe(true);
  });
});
