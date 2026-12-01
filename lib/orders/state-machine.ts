import crypto from "crypto";

export type OrderStatus =
  | "created"
  | "awaiting_seller"
  | "accepted"
  | "preparing"
  | "out_for_delivery"
  | "delivered"
  | "ready_for_pickup"
  | "picked_up"
  | "completed"
  | "rejected"
  | "expired"
  | "cancelled";

export type PaymentStatus =
  | "unpaid"
  | "awaiting_confirmation"
  | "paid_to_seller"
  | "pay_on_delivery"
  | "pay_at_store"
  | "disputed"
  | "refunded";

const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  created: ["awaiting_seller", "cancelled"],
  awaiting_seller: ["accepted", "rejected", "expired", "cancelled"],
  accepted: ["preparing", "cancelled"],
  preparing: ["out_for_delivery", "ready_for_pickup", "cancelled"],
  out_for_delivery: ["delivered"],
  ready_for_pickup: ["picked_up", "expired"],
  delivered: ["completed"],
  picked_up: ["completed"],
  completed: [],
  rejected: [],
  expired: [],
  cancelled: [],
};

const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  unpaid: ["awaiting_confirmation", "pay_on_delivery", "pay_at_store", "paid_to_seller"],
  awaiting_confirmation: ["paid_to_seller", "disputed", "unpaid"],
  pay_on_delivery: ["paid_to_seller", "disputed"],
  pay_at_store: ["paid_to_seller", "disputed"],
  paid_to_seller: ["disputed", "refunded"],
  disputed: ["paid_to_seller", "refunded"],
  refunded: [],
};

export function isOrderTransitionAllowed(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isPaymentTransitionAllowed(from: PaymentStatus, to: PaymentStatus): boolean {
  return PAYMENT_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canDeliverOrPickup(paymentStatus: PaymentStatus): boolean {
  return (
    paymentStatus === "paid_to_seller" ||
    paymentStatus === "pay_on_delivery" ||
    paymentStatus === "pay_at_store"
  );
}

export function generatePickupCode(): string {
  const num = crypto.randomInt(1000, 10000);
  return String(num);
}

export function requiresPickupPrepayment(noShowCount: number): boolean {
  return noShowCount >= 3;
}
