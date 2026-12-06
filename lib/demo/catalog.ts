export const CATEGORIES = [
  { id: "erkaklar", title: "Erkaklar", items: ["Bomber", "Paxtali futbolka", "Klassik ko‘ylak", "Kargo shim", "Jun kardigan"] },
  { id: "ayollar", title: "Ayollar", items: ["Midi ko‘ylak", "Yengil jilet", "Keng bichimli shim", "Satin bluzka", "Trikotaj yubka"] },
  { id: "poyabzal", title: "Poyabzal", items: ["Shahar krossovkasi", "Kanvas keda", "Yumshoq loafer", "Yengil sandaliya", "Kundalik botinka"] },
  { id: "aksessuar", title: "Aksessuarlar", items: ["Mini sumka", "Kanvas ryukzak", "Paxtali kepka", "Zamsh kamar", "Yengil sharf"] },
  { id: "bolalar", title: "Bolalar", items: ["Yumshoq svitshot", "Paxtali to‘plam", "Bolalar jileti", "Qulay shortik", "Rangli futbolka"] },
  { id: "sport", title: "Sport", items: ["Trening futbulka", "Yugurish shortigi", "Zal uchun to‘plam", "Sport xudi", "Yengil jogger"] },
] as const;

const brands = ["Atlas", "Oydin", "Meros", "Nilufar", "Sahro", "Barq", "Marvarid", "Lola", "Yulduz", "Shabada", "Chinor", "Zarhal"];
const lines = ["Studio", "Edit", "Lab", "Atelye", "Burchak", "Moda", "Kolleksiya", "Uy", "Forma"];

export const TONES = [
  { name: "Qora", ink: "#33272f", light: "#ece1d6", shade: "#b49986" },
  { name: "Lavanda", ink: "#43345d", light: "#dcd0f2", shade: "#9783be" },
  { name: "Qumrang", ink: "#735439", light: "#f3d9b5", shade: "#bb9166" },
  { name: "Zaytun", ink: "#364438", light: "#d7e1c5", shade: "#8a9c76" },
  { name: "Ko‘k", ink: "#2f4766", light: "#d3e3f1", shade: "#7798bc" },
  { name: "Gilos", ink: "#62354a", light: "#f0d3db", shade: "#bc8196" },
] as const;

export const DEMO_STORES = brands.flatMap((brand, i) =>
  lines.map((line, j) => ({ id: "demo-dokon-" + (i * lines.length + j + 1), name: brand + " " + line, tone: (i + j) % TONES.length }))
);

export const DEMO_PRODUCTS = DEMO_STORES.flatMap((shop, i) =>
  Array.from({ length: 10 }, (_, j) => {
    const category = CATEGORIES[(i * 7 + j) % CATEGORIES.length];
    const index = i * 10 + j + 1;
    const variant = category.items[(i + Math.floor(i / 6) + j * 3) % category.items.length];
    const tone = (i + j * 5) % TONES.length;
    const price = (79 + ((i * 17 + j * 29) % 67) * 9) * 1000;
    return {
      id: "demo-tovar-" + index,
      code: "D" + String(index).padStart(4, "0"),
      name: variant,
      category: category.id,
      shop,
      tone,
      price,
      stock: 4 + ((i * 7 + j * 3) % 31),
    };
  })
);

function normalized(value: string) {
  return value.toLocaleLowerCase("uz").replace(/['’‘ʻʼ]/g, "").trim();
}

export function filterDemoProducts({ query, category, shop, sort }: { query?: string; category?: string; shop?: string; sort?: string }) {
  const words = normalized(query || "").split(/\s+/).filter(Boolean);
  const items = DEMO_PRODUCTS.filter((p) => {
    if ((category && p.category !== category) || (shop && p.shop.id !== shop)) return false;
    const searchable = normalized([p.name, p.code, p.shop.name, TONES[p.tone].name, CATEGORIES.find((c) => c.id === p.category)?.title].join(" "));
    return words.every((word) => searchable.includes(word));
  });
  if (sort === "price-asc") items.sort((a, b) => a.price - b.price);
  if (sort === "price-desc") items.sort((a, b) => b.price - a.price);
  return items;
}

export type DemoProduct = typeof DEMO_PRODUCTS[number];
