"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, LayoutGrid, Shirt, ShoppingBag, User } from "lucide-react";

export function MobileBottomNav({ cartCount = 0 }: { cartCount?: number }) {
  const pathname = usePathname();

  const items = [
    { href: "/xaridor", label: "Asosiy", icon: Home, match: (path: string) => path === "/xaridor" },
    { href: "/xaridor/savat", label: "Savat", icon: ShoppingBag, badge: cartCount, match: (path: string) => path.startsWith("/xaridor/savat") },
    { href: "/xaridor/ai-stilist", label: "Stilist", icon: Shirt, featured: true, match: (path: string) => path.startsWith("/xaridor/ai-stilist") },
    { href: "/xaridor/katalog", label: "Katalog", icon: LayoutGrid, match: (path: string) => path.startsWith("/xaridor/katalog") },
    { href: "/xaridor/profil", label: "Profil", icon: User, match: (path: string) => path.startsWith("/xaridor/profil") || path.startsWith("/xaridor/buyurtmalar") },
  ];

  return (
    <nav className="buyer-bottom-dock md:hidden" aria-label="Asosiy navigatsiya">
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.match(pathname || "");
        if (item.featured) {
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`buyer-dock-feature ${active ? "is-active" : ""}`}
              aria-label="AI Stilist"
              aria-current={active ? "page" : undefined}
            >
              <span className="buyer-dock-feature-icon"><Icon /></span>
              <span>{item.label}</span>
            </Link>
          );
        }

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`buyer-dock-item ${active ? "is-active" : ""}`}
            aria-current={active ? "page" : undefined}
          >
            <span className="relative">
              <Icon />
              {typeof item.badge === "number" && item.badge > 0 && (
                <span className="buyer-count-badge">{item.badge > 99 ? "99+" : item.badge}</span>
              )}
            </span>
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
