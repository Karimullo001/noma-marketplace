const apparel = { sizes: ["XS", "S", "M", "L", "XL", "XXL"], materials: ["Paxta", "Zig‘ir", "Viskoza"], label: "Mato tarkibi" };
export function productOptions(type: string) {
  const name = type.toLowerCase();
  if (/poyabzal|krossovk|etik|tufli|sandal/.test(name)) return { sizes: ["36","37","38","39","40","41","42","43","44"], materials: ["Charm", "Zamsh", "To‘qima"], label: "Ustki material" };
  if (/sumka|kamar|aksessuar|soat|ko.zoynak/.test(name)) return { sizes: ["Standart","Kichik","O‘rta","Katta"], materials: ["Charm", "Metall", "To‘qima"], label: "Material" };
  if (/jinsi|shim/.test(name)) return { sizes: ["26","28","30","32","34","36","38"], materials: ["Denim", "Paxta", "Jun"], label: "Mato tarkibi" };
  if (/libos|yubka|ko.ylak/.test(name)) return { ...apparel, materials: ["Ipak", "Paxta", "Viskoza"] };
  if (/kurtka|palt[oó]|kostyum/.test(name)) return { ...apparel, materials: ["Jun", "Kaşmir", "Poliester"] };
  return apparel;
}
