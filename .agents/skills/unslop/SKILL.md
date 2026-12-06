---
name: unslop
description: Audits and refines NOMA screens so they feel intentionally designed rather than AI-generated. Use for UI polish, visual cleanup, storefront improvements, seller/admin dashboards and Telegram Mini Apps.
license: CC-BY-4.0
---

# NOMA Unslop

Adapted from **unslop** by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)). Original project: https://github.com/heydamir/unslop. Licensed under **CC BY 4.0**. This adaptation keeps the attribution and source link.

## Product direction

- **Product:** NOMA connects shoppers in Namangan with local fashion stores and their real products
- **Character:** confident, tactile, direct
- **World:** a considered local boutique — warm limestone, cotton, natural daylight, brushed metal and black ink
- **Moments:** real product photography is the main source of color; use one featured product or a clear, useful sales chart as the second focal point
- **Signature:** the NOMA line-mark with its discreet violet point, used consistently and not repeated as decoration

## NOMA visual system

- Keep the warm neutral base: page background near `#F7F6F3`, raised surfaces near white, primary text near `#171614`, secondary text near `#5E5A54`
- Keep the existing NOMA violet as a real brand accent, but use it sparingly for selection, primary actions or one key figure
- Product images, stock, prices and real store content carry the visual richness
- Liquid Glass is reserved for navigation, headers, menus and a small number of floating controls. Product cards, forms, tables and dashboard metrics should remain calm, readable surfaces
- Prefer hairline borders, neutral shadows, consistent 4px spacing steps, controls at 8–10px radius, cards at 12–16px and panels at 14–20px
- Keep the existing NOMA logo and one-time logo reveal; avoid extra animated decorations

## Audit before editing

Inspect the actual screen and its rendering when possible. List concrete findings with file/component locations. Check:

1. **Surfaces and color:** remove violet-to-blue gradients, colored radial washes, neon borders and glow shadows. Use one neutral ramp and one restrained accent
2. **Type:** remove excessive 800/900 weights, all-caps tracked labels, gradient text and inconsistent type sizes. Prefer 400–600 weights
3. **Icons:** use the project's Lucide set at consistent 16–18px size and 1.5–2px stroke. Replace decorative emoji with meaningful icons or nothing
4. **Spacing:** use a 4px grid; align sibling rows, cards and icon-label columns; keep group spacing larger than item spacing
5. **Copy:** remove unsupported speed/scale claims, hype, unnecessary exclamation marks and trailing periods on short labels. Use direct Uzbek copy
6. **Components:** avoid glowing pills, excessive pills, mini charts in every metric card and identical dashboard tiles. Preserve semantic status colors
7. **Layout:** preserve existing features and section order. Keep desktop dashboards at real app proportions; keep Telegram Mini Apps naturally mobile
8. **Visuals:** use real product images and product data. Do not add glossy blobs, generic AI art, fake UI or decorative objects
9. **Motion:** remove unexplained loops, breathing glows, card zoom and bouncy transitions. Keep only short state feedback, menu transitions and the requested logo reveal

## Working order

Complete one pass across the screen before starting the next:

1. Spacing and alignment
2. Surfaces and color
3. Icons
4. Copy
5. Type
6. Layout
7. Component details and radii
8. Product visuals
9. Motion

Keep the product's features, logic, data and section order unchanged unless the user asks. Never invent claims, data or UI behavior. Do not add runtime dependencies for cosmetic effects without a clear need. Preserve keyboard focus, contrast, reduced-motion support and the CSS fallback for browsers that do not support SVG backdrop filters.

## Verification

- Run production build and TypeScript checks after changes
- Run relevant tests
- Check buyer, seller and admin views at desktop and mobile widths
- Check Telegram WebView fallback for Liquid Glass
- Compare the rendered result against the audit and fix any remaining listed issues
- Report what was actually tested; never claim a visual browser check if no screenshot or browser render was inspected
