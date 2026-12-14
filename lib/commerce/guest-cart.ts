import type { CartItem } from "@/types/database";

export type GuestCartItem = CartItem;
const key = "noma_guest_cart";

export function readGuestCart(): GuestCartItem[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(rows)) return [];
    return rows.filter((row): row is GuestCartItem =>
      row && typeof row.id === "string" && typeof row.product_id === "string" &&
      typeof row.variant_id === "string" && Number.isInteger(row.quantity) && row.quantity > 0 &&
      row.product?.id === row.product_id && row.variant?.id === row.variant_id
    );
  } catch {
    return [];
  }
}

export function writeGuestCart(items: GuestCartItem[]) {
  localStorage.setItem(key, JSON.stringify(items));
  window.dispatchEvent(new Event("noma:guest-cart"));
}
