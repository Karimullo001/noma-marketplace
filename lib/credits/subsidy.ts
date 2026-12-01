import { V2_CONFIG } from "@/lib/config";

export type SellerCreditStatus =
  | "pending_window"
  | "accrued"
  | "applied_to_subscription"
  | "settled"
  | "voided";

/**
 * Only 'accrued' credits can be spent or settled.
 * 'pending_window' credits MUST NEVER be used until RETURN_WINDOW_DAYS elapses with no open return.
 */
export function canUseSellerCredit(status: SellerCreditStatus): boolean {
  return status === "accrued";
}

/**
 * D8: Discounts and points NEVER reduce seller payout.
 * seller_payout_uzs = full price + delivery
 * customer_pay_uzs = seller_payout_uzs - subsidy
 * noma_subsidy_uzs = subsidy
 */
export function calculateOrderSplitUzs(params: {
  sellerPayoutUzs: number;
  requestedDiscountUzs: number;
  subsidyEnabled?: boolean;
}): { sellerPayoutUzs: number; customerPayUzs: number; nomaSubsidyUzs: number } {
  const enabled = params.subsidyEnabled ?? V2_CONFIG.subsidyEnabled;
  const payout = Math.max(0, Math.floor(params.sellerPayoutUzs));
  if (!enabled || params.requestedDiscountUzs <= 0) {
    return { sellerPayoutUzs: payout, customerPayUzs: payout, nomaSubsidyUzs: 0 };
  }
  const roundedDiscount = Math.min(payout, Math.floor(params.requestedDiscountUzs / 100) * 100);
  return {
    sellerPayoutUzs: payout,
    customerPayUzs: payout - roundedDiscount,
    nomaSubsidyUzs: roundedDiscount,
  };
}
