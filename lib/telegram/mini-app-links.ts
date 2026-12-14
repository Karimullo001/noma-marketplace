const miniAppLinks = {
  customer: {
    entry: "/xaridor/tg",
    destinations: { orders: "/xaridor/buyurtmalar", profile: "/xaridor/profil" },
  },
  seller: {
    entry: "/sotuvchi/tg",
    destinations: { stock: "/sotuvchi/ombor", orders: "/sotuvchi/buyurtmalar", analytics: "/sotuvchi/tahlil" },
  },
  admin: { entry: "/admin/tg", destinations: { subscriptions: "/admin/ai-tolovlar" } },
} as const;

type MiniAppBot = keyof typeof miniAppLinks;

export function getTelegramMiniAppUrl<Bot extends MiniAppBot>(
  siteUrl: string,
  bot: Bot,
  target: keyof (typeof miniAppLinks)[Bot]["destinations"] & string
): string {
  const url = new URL(miniAppLinks[bot].entry, siteUrl);
  url.searchParams.set("open", target);
  return url.toString();
}

export function getTelegramMiniAppDestination(bot: MiniAppBot, search: string): string | null {
  const targets = new URLSearchParams(search).getAll("open");
  if (targets.length !== 1) return null;
  const destinations: Readonly<Record<string, string>> = miniAppLinks[bot].destinations;
  const target = targets[0];
  return Object.prototype.hasOwnProperty.call(destinations, target) ? destinations[target] : null;
}
