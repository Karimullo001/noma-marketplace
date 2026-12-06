import { describe, expect, it } from "vitest";
import { getHomepageProductSections } from "@/lib/homepage-products";

const product = (id: string) => ({ id });

describe("homepage product sections", () => {
  it("does not repeat the same item in new and popular sections for a small catalogue", () => {
    const item = product("one");
    const sections = getHomepageProductSections([item], [item], []);
    expect(sections.gridNewArrivals.map((p) => p.id)).toEqual(["one"]);
    expect(sections.gridDiscounts).toEqual([]);
    expect(sections.featuredProducts).toEqual([]);
  });

  it("keeps discounted items that are not already shown in new arrivals", () => {
    const sections = getHomepageProductSections(
      [product("new")],
      [product("new"), product("popular")],
      [product("new"), product("discount")]
    );
    expect(sections.gridNewArrivals.map((p) => p.id)).toEqual(["new"]);
    expect(sections.gridDiscounts.map((p) => p.id)).toEqual(["discount"]);
  });

  it("uses a carousel only for larger catalogues and avoids cross-section duplicates", () => {
    const products = Array.from({ length: 8 }, (_, i) => product(String(i)));
    const sections = getHomepageProductSections(products, products, []);
    const visibleIds = [
      ...sections.featuredProducts,
      ...sections.gridNewArrivals,
      ...sections.gridDiscounts,
    ].map((p) => p.id);
    expect(sections.featuredProducts).toHaveLength(5);
    expect(sections.gridNewArrivals).toHaveLength(3);
    expect(new Set(visibleIds).size).toBe(visibleIds.length);
  });
});
