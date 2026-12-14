const appOrigin = "https://noma.invalid";

type Portal = "xaridor" | "sotuvchi" | "admin";

export function getLoginDestination(value: string | null | undefined, portal?: Portal): string {
  const fallback = `/${portal || "xaridor"}`;
  if (!value?.startsWith("/")) return fallback;

  try {
    const url = new URL(value, appOrigin);
    if (url.origin !== appOrigin || !/^\/(xaridor|sotuvchi|admin)(\/|$)/.test(url.pathname)) return fallback;
    if (portal && url.pathname !== fallback && !url.pathname.startsWith(`${fallback}/`)) return fallback;
    if (/^\/(xaridor|sotuvchi|admin)\/(kirish|tg)(\/|$)/.test(url.pathname)) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

export function getLoginUrl(origin: string | URL, destination: string, error?: string) {
  const next = getLoginDestination(destination);
  const portal = next.startsWith("/sotuvchi/") || next === "/sotuvchi" ? "sotuvchi"
    : next.startsWith("/admin/") || next === "/admin" ? "admin" : "xaridor";
  const login = new URL(`/${portal}/kirish`, origin);
  if (next !== `/${portal}`) login.searchParams.set("next", next);
  if (error) login.searchParams.set("error", error);
  return login;
}
