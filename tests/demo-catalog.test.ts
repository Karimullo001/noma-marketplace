import { describe, expect, it } from "vitest";
import { CATEGORIES, DEMO_PRODUCTS, DEMO_STORES, filterDemoProducts } from "@/lib/demo/catalog";
import { isNomaDemo, NOMA_DEMO_BRANCH } from "@/lib/demo/preview-env";

describe("NOMA synthetic catalog", () => {
  it("generates exactly 108 unique stores and 1080 linked products, ten per store", () => {
    expect(DEMO_STORES).toHaveLength(108);
    expect(new Set(DEMO_STORES.map((store) => store.name)).size).toBe(108);
    expect(DEMO_PRODUCTS).toHaveLength(1080);
    expect(new Set(DEMO_PRODUCTS.map((product) => product.id)).size).toBe(1080);
    for (const store of DEMO_STORES) expect(filterDemoProducts({ shop: store.id })).toHaveLength(10);
  });
  it("searches, filters and sorts the demo catalog without a database", () => {
    const item = DEMO_PRODUCTS[187];
    expect(filterDemoProducts({ query: item.code }).map((product) => product.id)).toEqual([item.id]);
    expect(filterDemoProducts({ query: "not present in this fixture" })).toHaveLength(0);
    for (const cat of CATEGORIES) expect(filterDemoProducts({ category: cat.id }).length).toBeGreaterThan(100);
    const sorted = filterDemoProducts({ sort: "price-asc" });
    expect(sorted.every((p, i) => i === 0 || p.price >= sorted[i - 1].price)).toBe(true);
  });
  it("cannot turn on in production and is isolated to the demo preview", () => {
    expect(isNomaDemo({ VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: NOMA_DEMO_BRANCH, NOMA_LOCAL_DEMO: "1" })).toBe(false);
    expect(isNomaDemo({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "main" })).toBe(false);
    expect(isNomaDemo({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: NOMA_DEMO_BRANCH })).toBe(true);
    expect(isNomaDemo({ NODE_ENV: "development", NOMA_LOCAL_DEMO: "1" })).toBe(true);
  });
});
