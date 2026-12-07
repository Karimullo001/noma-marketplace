"use client";

import { useEffect } from "react";

const GLASS_TARGETS = [
  ".noma-glass-header",
  ".noma-glass-dark",
  ".noma-glass-bottom-nav",
  ".noma-glass-menu",
  ".noma-glass-tabs",
  ".noma-glass-sidebar",
  ".noma-admin-topbar",
  ".noma-admin-sidebar",
  ".noma-admin-mobile-nav",
].join(",");

function displacementMap(width: number, height: number, radius: number, depth: number) {
  const top = Math.ceil((radius / height) * 15);
  const bottom = Math.floor(100 - (radius / height) * 15);
  const left = Math.ceil((radius / width) * 15);
  const right = Math.floor(100 - (radius / width) * 15);
  const svg =
    '<svg height="' + height + '" width="' + width + '" viewBox="0 0 ' + width + ' ' + height + '" xmlns="http://www.w3.org/2000/svg">' +
    '<defs>' +
    '<linearGradient id="noma-y" x1="0" x2="0" y1="' + top + '%" y2="' + bottom + '%">' +
    '<stop offset="0%" stop-color="#0F0" /><stop offset="100%" stop-color="#000" />' +
    '</linearGradient>' +
    '<linearGradient id="noma-x" x1="' + left + '%" x2="' + right + '%" y1="0" y2="0">' +
    '<stop offset="0%" stop-color="#F00" /><stop offset="100%" stop-color="#000" />' +
    '</linearGradient>' +
    '</defs><rect width="' + width + '" height="' + height + '" fill="#808080" />' +
    '<g filter="blur(2px)"><rect width="' + width + '" height="' + height + '" fill="#000080" />' +
    '<rect width="' + width + '" height="' + height + '" fill="url(#noma-y)" style="mix-blend-mode:screen" />' +
    '<rect width="' + width + '" height="' + height + '" fill="url(#noma-x)" style="mix-blend-mode:screen" />' +
    '<rect x="' + depth + '" y="' + depth + '" width="' + Math.max(1, width - 2 * depth) + '" height="' + Math.max(1, height - 2 * depth) + '" fill="#808080" rx="' + radius + '" ry="' + radius + '" filter="blur(' + depth + 'px)" />' +
    '</g></svg>';

  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

function displacementFilter(
  width: number,
  height: number,
  radius: number,
  depth: number,
  strength: number,
) {
  const map = displacementMap(width, height, radius, depth);
  const svg =
    '<svg height="' + height + '" width="' + width + '" viewBox="0 0 ' + width + ' ' + height + '" xmlns="http://www.w3.org/2000/svg">' +
    '<defs><filter id="displace" color-interpolation-filters="sRGB">' +
    '<feImage x="0" y="0" width="' + width + '" height="' + height + '" href="' + map + '" result="displacementMap" />' +
    '<feDisplacementMap in="SourceGraphic" in2="displacementMap" scale="' + strength + '" xChannelSelector="R" yChannelSelector="G" />' +
    '</filter></defs></svg>';

  return "data:image/svg+xml;utf8," + encodeURIComponent(svg) + "#displace";
}

export function LiquidGlassEnhancer() {
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof ResizeObserver === "undefined" ||
      typeof MutationObserver === "undefined"
    ) {
      return;
    }

    const supportProbe = document.createElement("div");
    supportProbe.style.backdropFilter = 'url("#noma-glass-test")';
    const supportsFilterUrl =
      supportProbe.style.backdropFilter === 'url("#noma-glass-test")' ||
      supportProbe.style.backdropFilter === "url(#noma-glass-test)";

    // SVG displacement maps are deliberately skipped on coarse-pointer devices.
    // Telegram WebViews still get the CSS blur/tint fallback without the extra filter pass.
    const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;
    if (!supportsFilterUrl || isCoarsePointer) return;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        const rect = element.getBoundingClientRect();
        const width = Math.round(rect.width);
        const height = Math.round(rect.height);
        if (width < 8 || height < 8) continue;

        const style = window.getComputedStyle(element);
        const parsedRadius = Number.parseFloat(style.borderTopLeftRadius) || 16;
        const radius = Math.max(4, Math.min(parsedRadius, Math.min(width, height) / 2));
        const depth = Math.max(2, Math.min(7, Math.round(Math.min(width, height) * 0.08)));
        const strength = Math.max(24, Math.min(42, Math.round(Math.min(width, height) * 0.62)));
        const filter = displacementFilter(width, height, radius, depth, strength);
        const value = 'blur(3px) url("' + filter + '") blur(13px) saturate(1.16) brightness(1.025)';
        element.style.setProperty("backdrop-filter", value);
        element.style.setProperty("-webkit-backdrop-filter", value);
      }
    });

    const register = (element: HTMLElement) => {
      // The matte buyer theme deliberately uses a simple, non-distorting CSS blur.
      if (!element.closest(".noma-matte-buyer")) resizeObserver.observe(element);
    };
    const scan = (root: ParentNode) => {
      if (root instanceof HTMLElement && root.matches(GLASS_TARGETS)) register(root);
      root.querySelectorAll<HTMLElement>(GLASS_TARGETS).forEach(register);
    };

    scan(document);
    const mutationObserver = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (node instanceof HTMLElement) scan(node);
        });
      }
    });
    mutationObserver.observe(document.body, { childList: true, subtree: true });

    return () => {
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      document.querySelectorAll<HTMLElement>(GLASS_TARGETS).forEach((element) => {
        element.style.removeProperty("backdrop-filter");
        element.style.removeProperty("-webkit-backdrop-filter");
      });
    };
  }, []);

  return null;
}
