export const buyerCheckoutPath = "/xaridor/buyurtma";
export const guestCheckoutPath = "/xaridor/savat?checkout=resume";
export const buyerSubscriptionsPath = "/xaridor/profil/obunalar";

export function getBuyerProductPath(slug: string) {
  return `/xaridor/mahsulot/${encodeURIComponent(slug)}`;
}

export function isBuyerCheckoutPath(path: string) {
  return path === buyerCheckoutPath || path.startsWith(`${buyerCheckoutPath}/`);
}
