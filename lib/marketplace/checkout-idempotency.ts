const CHECKOUT_IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{16,128}$/;

export function isValidCheckoutIdempotencyKey(
  value: string | null | undefined
): value is string {
  return typeof value === "string" && CHECKOUT_IDEMPOTENCY_KEY_PATTERN.test(value);
}
