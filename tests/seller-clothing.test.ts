import { expect, it } from "vitest";
import { productOptions } from "@/lib/commerce/product-options";
import { productFormSchema } from "@/lib/validation/schemas";

it("suggests sizes and materials from catalog slugs and a seller's own type", () => {
  expect(productOptions("erkaklar-poyabzallar").sizes).toContain("42");
  expect(productOptions("Yozgi sandal").materials).toContain("Charm");
  expect(productOptions("ayollar-yubkalar").materials).toContain("Ipak");
  expect(productOptions("sumka").sizes).toContain("Standart");
});

it("validates a named type while accepting previous product forms", () => {
  const product = {
    name:"Namuna libos", description:"Namuna libos tavsifi", category_id:"45076be1-5b18-452c-b4ca-4403507141a8",
    gender:"women", condition:"new", base_price:120000, images:["https://example.org/image.webp"],
    variants:[{size:"M",color:"Oq",stock_quantity:1}],
  };
  expect(productFormSchema.safeParse(product).success).toBe(true);
  expect(productFormSchema.safeParse({...product,clothing_type:"  Kimono  "}).data?.clothing_type).toBe("Kimono");
  expect(productFormSchema.safeParse({...product,clothing_type:" "}).success).toBe(false);
});
