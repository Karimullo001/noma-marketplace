type Relation<T> = T | T[] | null | undefined;

export interface CheckoutStoreState {
  status?: string | null;
  verification_status?: string | null;
}

interface CheckoutProductState<S> {
  is_active?: boolean | null;
  is_archived?: boolean | null;
  moderation_status?: string | null;
  hidden_due_to_reports?: boolean | null;
  store?: Relation<S>;
}

interface CheckoutVariantState {
  active?: boolean | null;
  stock_quantity?: number | null;
}

function one<T>(value: Relation<T>): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

export function cartLineHasStock(variant: CheckoutVariantState | null | undefined, quantity: number): boolean {
  return Boolean(
    variant &&
      variant.active === true &&
      Number.isInteger(quantity) &&
      quantity > 0 &&
      typeof variant.stock_quantity === "number" &&
      variant.stock_quantity >= quantity
  );
}

/** Checkout must not silently drop a missing or no-longer-purchasable cart line. */
export function getPurchasableCartLine<
  S extends CheckoutStoreState,
  P extends CheckoutProductState<S>,
  V extends CheckoutVariantState,
>(row: { product: Relation<P>; variant: Relation<V>; quantity: number }) {
  const product = one(row.product);
  const variant = one(row.variant);
  const store = one<S>(product?.store);
  if (
    !product ||
    product.is_active !== true ||
    product.is_archived ||
    product.moderation_status !== "approved" ||
    product.hidden_due_to_reports ||
    !store ||
    store.status !== "active" ||
    store.verification_status !== "approved" ||
    !variant ||
    !cartLineHasStock(variant, row.quantity)
  ) {
    return null;
  }

  return { product, store, variant };
}
