export interface PublicStoreVisibility {
  status?: string | null;
  verification_status?: string | null;
}

export interface PublicProductVisibility {
  is_active?: boolean | null;
  is_archived?: boolean | null;
  hidden_due_to_reports?: boolean | null;
}

/**
 * A product is publicly purchasable only when its store has been approved.
 * Individual product moderation is deliberately not part of publication gating.
 */
export function isPublicStoreVisible(
  store: PublicStoreVisibility | null | undefined
): boolean {
  return store?.status === "active" && store.verification_status === "approved";
}

export function isPublicProductVisible(
  product: PublicProductVisibility | null | undefined,
  store: PublicStoreVisibility | null | undefined
): boolean {
  return Boolean(
    product &&
      product.is_active === true &&
      product.is_archived === false &&
      product.hidden_due_to_reports !== true &&
      isPublicStoreVisible(store)
  );
}
