import { describe, expect, it } from "vitest";
import { MESSAGES, parseLocale, translate, translateCategory } from "@/lib/i18n";

describe("locale dictionaries", () => {
  it("contains the same translation keys for Uzbek, Russian and English", () => {
    const uz = Object.keys(MESSAGES.uz).sort();
    expect(Object.keys(MESSAGES.ru).sort()).toEqual(uz);
    expect(Object.keys(MESSAGES.en).sort()).toEqual(uz);
  });

  it("persists only supported locale values", () => {
    expect(parseLocale("uz")).toBe("uz");
    expect(parseLocale("ru")).toBe("ru");
    expect(parseLocale("en")).toBe("en");
    expect(parseLocale("xx")).toBe("uz");
  });

  it("returns localized copy for core customer flows", () => {
    expect(translate("ru", "placeOrder")).toBe("Оформить заказ");
    expect(translate("en", "profilePersonalInfo")).toBe("Personal information");
    expect(translate("uz", "helpAndContact")).toBe("Yordam va murojaat");
  });

  it("localizes known category names and preserves unknown seller-defined names", () => {
    expect(translateCategory("ru", "erkaklar-poyabzallar", "Original")).toBe("Обувь");
    expect(translateCategory("en", "erkaklar-poyabzallar", "Original")).toBe("Shoes");
    expect(translateCategory("uz", "erkaklar-poyabzallar", "Original")).toBe("Poyabzallar");
    expect(translateCategory("ru", "seller-custom-category", "Original category")).toBe("Original category");
  });
});
