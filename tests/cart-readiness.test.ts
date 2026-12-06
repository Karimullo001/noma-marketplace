import { describe, expect, it } from "vitest";
import { cartLineHasStock, getPurchasableCartLine } from "@/lib/commerce/cart-readiness";

const store = { status: "active", verification_status: "approved" };
const product = {
  is_active: true,
  is_archived: false,
  moderation_status: "approved",
  hidden_due_to_reports: false,
  store,
};
const variant = { active: true, stock_quantity: 3 };
const row = { product, variant, quantity: 2 };

describe("buyer checkout cart readiness", () => {
  it("handles the single-object and embedded-array formats", () => {
    expect(getPurchasableCartLine(row)).toEqual({ product, store, variant });
    expect(getPurchasableCartLine({ ...row, product: [{ ...product, store: [store] }], variant: [variant] })?.store).toEqual(store);
  });
  it("blocks missing products and variants instead of passing null into checkout", () => {
    expect(getPurchasableCartLine({ ...row, product: null })).toBeNull();
    expect(getPurchasableCartLine({ ...row, variant: [] })).toBeNull();
    expect(getPurchasableCartLine({ ...row, product: { ...product, store: null } })).toBeNull();
  });
  it("blocks an archived or hidden item and an unapproved store", () => {
    expect(getPurchasableCartLine({ ...row, product: { ...product, is_archived: true } })).toBeNull();
    expect(getPurchasableCartLine({ ...row, product: { ...product, hidden_due_to_reports: true } })).toBeNull();
    expect(getPurchasableCartLine({ ...row, product: { ...product, store: { ...store, verification_status: "pending" } } })).toBeNull();
  });
  it("requires a live variant with enough stock for the selected quantity", () => {
    expect(cartLineHasStock(variant, 3)).toBe(true);
    expect(cartLineHasStock(variant, 4)).toBe(false);
    expect(cartLineHasStock(variant, 1.5)).toBe(false);
    expect(cartLineHasStock({ ...variant, active: false }, 1)).toBe(false);
    expect(getPurchasableCartLine({ ...row, quantity: 4 })).toBeNull();
  });
});
