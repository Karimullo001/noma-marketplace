const OCCASION_CATEGORY_MAP: Record<string, string[]> = {
  klassik: ["kostyum", "ko'ylak", "shim", "tuflya", "galstuk", "poyabzal", "klassik", "rasmiy", "to'y", "libos", "ofis"],
  "to'y": ["kostyum", "ko'ylak", "shim", "tuflya", "galstuk", "poyabzal", "klassik", "rasmiy", "to'y", "libos"],
  sport: ["krossovka", "krossovka", "sport", "futbolka", "shim", "erkin", "jogger", "trener"],
  casual: ["futbolka", "jinsi", "krossovka", "casual", "kundalik", "erkin", "ko'ylak"],
  bahorgi: ["ko'ylak", "yubka", "yengil", "bahor", "bluzka", "poyabzal", "sandal"],
  elegant: ["ko'ylak", "kostyum", "tuflya", "klassik", "poyabzal", "libos", "rasmiy"],
};

export function getRelevantCategories(prompt: string): string[] {
  const lower = prompt.toLocaleLowerCase("uz-UZ");
  const matched: string[] = [];
  for (const [keyword, categories] of Object.entries(OCCASION_CATEGORY_MAP)) {
    if (lower.includes(keyword)) matched.push(...categories);
  }
  return Array.from(new Set(matched));
}
