import { expect, it } from "vitest";
import { fulfillmentLabel, sellerOrderActions } from "@/lib/utils";
import { checkoutSchema, orderStatusUpdateSchema } from "@/lib/validation/schemas";

const pickup = { status: "ready", fulfillment_type: "pickup", payment_method: "card_on_delivery", payment_status: "unpaid" } as const;

it("requires confirmation before handoff and never sends a pickup to a courier", () => {
  expect(sellerOrderActions(pickup)).toEqual(["cancelled"]);
  expect(sellerOrderActions({ ...pickup, payment_status: "pending" })).toEqual([]);
  expect(sellerOrderActions({ ...pickup, payment_status: "paid" })).toEqual(["delivered"]);
  expect(sellerOrderActions({ ...pickup, payment_method: "cash_on_delivery" })).toEqual(["delivered", "cancelled"]);
  expect(fulfillmentLabel("ready", "pickup")).toContain("Olib ketish");
});

it("requires verified payment before taxi dispatch and delivery", () => {
  const delivery = { ...pickup, fulfillment_type: "delivery" };
  expect(sellerOrderActions(delivery)).not.toContain("shipped");
  expect(sellerOrderActions({...delivery, payment_status: "paid"})).toContain("shipped");
  expect(sellerOrderActions({ ...delivery, status: "shipped" })).toEqual([]);
  expect(sellerOrderActions({ ...delivery, status: "shipped", payment_status: "paid" })).toEqual(["delivered"]);
});

it("rejects fractional delivery fees and missing coordinates disguised as zero", () => {
  expect(orderStatusUpdateSchema.safeParse({status: "accepted", delivery_fee: 1.5}).success).toBe(false);
  const input = { customer_name: "Test Buyer", customer_phone: "+998901234567", delivery_address: "Test address", payment_method: "card_on_delivery", offer_accepted: true };
  expect(checkoutSchema.safeParse({...input, latitude: 41, longitude: 71}).success).toBe(true);
  expect(checkoutSchema.safeParse({...input, latitude: null, longitude: ""}).success).toBe(false);
  expect(checkoutSchema.safeParse({...input, fulfillment_type: "pickup", offer_accepted: false}).success).toBe(false);
});
