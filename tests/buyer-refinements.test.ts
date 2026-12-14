import { describe, expect, it } from "vitest";
import { matchesClothingType } from "@/lib/commerce/clothing-types";
import { parseBuyerAppearance, resolveBuyerTheme } from "@/lib/commerce/buyer-appearance";
import { getBuyerProductPath } from "@/lib/commerce/buyer-access";

describe("buyer refinements", () => {
  it("groups related catalog types across departments without matching unrelated clothes", () => {
    expect(matchesClothingType("footwear", "erkaklar-poyabzallar")).toBe(true);
    expect(matchesClothingType("footwear", "sport-krossovkalar")).toBe(true);
    expect(matchesClothingType("footwear", "ayollar-ustki-kiyimlar")).toBe(false);
    expect(matchesClothingType("tops", "ayollar-toplar")).toBe(true);
    expect(matchesClothingType("tops", "ayollar-liboslar")).toBe(false);
  });

  it("changes auto appearance at 07:00 and 19:00 Namangan time", () => {
    expect(parseBuyerAppearance("unknown")).toBe("light");
    expect(resolveBuyerTheme("auto", new Date("2026-12-07T01:59:00Z"))).toBe("dark");
    expect(resolveBuyerTheme("auto", new Date("2026-12-07T02:00:00Z"))).toBe("light");
    expect(resolveBuyerTheme("auto", new Date("2026-12-07T14:00:00Z"))).toBe("dark");
    expect(resolveBuyerTheme("light", new Date("2026-12-07T14:00:00Z"))).toBe("light");
  });

  it("uses the returned catalog slug as one product route segment", () => {
    expect(getBuyerProductPath("oq-koylak")).toBe("/xaridor/mahsulot/oq-koylak");
    expect(getBuyerProductPath("look?tab=1")).toBe("/xaridor/mahsulot/look%3Ftab%3D1");
  });
});
