export function getHomepageProductSections<T extends { id: string }>(
  newArrivals: readonly T[],
  popularProducts: readonly T[],
  discountProducts: readonly T[],
  limit = 4
) {
  // Keep the hero carousel for larger catalogs only. Small catalogs should
  // show each product once in the main grid, not repeat it in two sections.
  const featuredProducts = newArrivals.length > limit + 2 ? newArrivals.slice(0, 5) : [];
  const gridNewArrivals = featuredProducts.length
    ? newArrivals.slice(featuredProducts.length, featuredProducts.length + limit)
    : newArrivals.slice(0, limit);

  const alreadyShown = new Set(
    [...featuredProducts, ...gridNewArrivals].map((product) => product.id)
  );
  const secondarySource = discountProducts.length > 0 ? discountProducts : popularProducts;
  const gridDiscounts = secondarySource
    .filter((product) => !alreadyShown.has(product.id))
    .slice(0, limit);

  return { featuredProducts, gridNewArrivals, gridDiscounts };
}
