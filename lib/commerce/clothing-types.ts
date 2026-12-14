export const clothingTypes = {
  tops: { uz: "Ko‘ylak va futbolkalar", ru: "Рубашки и футболки", en: "Shirts & tees", categories: ["erkaklar-koylaklar", "erkaklar-futbolkalar", "ayollar-toplar"] },
  bottoms: { uz: "Shim va jinsilar", ru: "Брюки и джинсы", en: "Trousers & jeans", categories: ["erkaklar-shimlar", "erkaklar-jinsilar", "ayollar-shimlar", "ayollar-jinsilar"] },
  dresses: { uz: "Libos va yubkalar", ru: "Платья и юбки", en: "Dresses & skirts", categories: ["ayollar-liboslar", "ayollar-yubkalar"] },
  outerwear: { uz: "Ustki kiyimlar", ru: "Верхняя одежда", en: "Outerwear", categories: ["erkaklar-kurtkalar", "ayollar-ustki-kiyimlar"] },
  suits: { uz: "Kostyumlar", ru: "Костюмы", en: "Suits", categories: ["erkaklar-kostyumlar"] },
  sportswear: { uz: "Sport kiyimlari", ru: "Спортивная одежда", en: "Sportswear", categories: ["sport-kiyimlari"] },
  footwear: { uz: "Poyabzal", ru: "Обувь", en: "Footwear", categories: ["erkaklar-poyabzallar", "ayollar-poyabzallar", "bolalar-poyabzal", "sport-krossovkalar"] },
  accessories: { uz: "Aksessuarlar", ru: "Аксессуары", en: "Accessories", categories: ["aksessuarlar", "aksessuarlar-soatlar", "aksessuarlar-kamarlar", "aksessuarlar-kozoynaklar", "aksessuarlar-sumkalar", "ayollar-sumkalar", "sport-aksessuarlar"] },
} as const;

export type ClothingType = keyof typeof clothingTypes;

export function parseClothingType(value: unknown): ClothingType | null {
  return typeof value === "string" && Object.hasOwn(clothingTypes, value) ? value as ClothingType : null;
}

export function matchesClothingType(type: ClothingType, category: string) {
  return (clothingTypes[type].categories as readonly string[]).includes(category);
}
