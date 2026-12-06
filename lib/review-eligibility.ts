export function isReviewEligible(orderStatus: string, productWasPurchased: boolean): boolean {
  return orderStatus === "delivered" && productWasPurchased;
}
