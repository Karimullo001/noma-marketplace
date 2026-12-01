import { V2_CONFIG } from "@/lib/config";

export type ReturnStatus =
  | "requested"
  | "seller_review"
  | "approved"
  | "return_shipped"
  | "received"
  | "refunded"
  | "exchanged"
  | "rejected"
  | "escalated"
  | "admin_decision";

const RETURN_TRANSITIONS: Record<ReturnStatus, ReturnStatus[]> = {
  requested: ["seller_review", "approved", "rejected", "escalated"],
  seller_review: ["approved", "rejected", "escalated"],
  approved: ["return_shipped", "refunded", "exchanged"],
  return_shipped: ["received"],
  received: ["refunded", "exchanged"],
  rejected: ["escalated"],
  escalated: ["admin_decision", "approved", "rejected", "refunded"],
  admin_decision: [],
  refunded: [],
  exchanged: [],
};

export function isReturnTransitionAllowed(from: ReturnStatus, to: ReturnStatus): boolean {
  return RETURN_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isReturnWindowOpen(deliveredAt: Date, now = new Date()): boolean {
  const windowMs = V2_CONFIG.returnWindowDays * 24 * 3600_000;
  return now.getTime() - deliveredAt.getTime() <= windowMs;
}

export function canReturnCategory(isHygiene: boolean): boolean {
  return !isHygiene;
}

export function roundPromoPriceUzs(priceUzs: number, discountPct: number): number {
  const discounted = Math.floor((priceUzs * (100 - discountPct)) / 100);
  return Math.floor(discounted / 100) * 100;
}
