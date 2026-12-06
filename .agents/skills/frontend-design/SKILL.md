---
name: noma-frontend-design
description: Design and refine NOMA marketplace interfaces using its real fashion-marketplace context, established luxury-casual direction, and accessible responsive patterns.
license: Apache-2.0; adapted from anthropics/skills frontend-design.
---

# NOMA Frontend Design

Source inspiration: https://github.com/anthropics/skills/tree/main/skills/frontend-design. This file is a NOMA-specific adaptation, not a copy of the upstream skill.

## Product brief

NOMA is a Namangan fashion marketplace for customers, independent sellers and platform administrators. Its interface should feel like a carefully edited fashion retailer, not a generic SaaS dashboard or template marketplace.

The established visual direction is luxury-casual menswear: warm light neutrals, restrained graphite, quiet white surfaces, subtle borders, real product photography and selective Liquid Glass in navigation chrome. Preserve the existing NOMA logo and brand character.

## Design tokens and rules

- Surfaces: warm off-white page canvas, white content surfaces, graphite text and muted slate secondary text.
- Accent: use NOMA's existing accent token for primary actions and meaningful statuses only. Do not add extra gradients, neon colors or random accent hues.
- Type: use the existing font system and a deliberate hierarchy. Prefer sentence case, readable line lengths and purposeful weights. Avoid all-caps eyebrow labels, gratuitous tracking and excessively heavy weights.
- Geometry: 12–16px controls and cards, 16–20px larger panels. Do not force one radius onto every component.
- Spacing: consistent 4px rhythm. Group related actions; use whitespace to clarify hierarchy.
- Glass: limit refraction and translucency to headers, navigation, menus and selected overlays. Product detail content and forms must remain legible and stable.
- Photography: real product and store images first. Never fabricate brand/model claims or use decorative stock imagery as product content.
- Motion: purposeful response to user actions only. Respect reduced-motion preferences; avoid blanket transition-all, hover zoom and motion that does not communicate state.

## Layout and role separation

- Buyer: discovery, trustworthy product details, filters, variant/stock clarity, cart and a low-friction checkout. Make price, size, color, seller and delivery terms easy to scan.
- Seller: operational clarity. Product management, inventory and orders should be fast to find; destructive actions need a clear state and error feedback.
- Admin: dense information may be appropriate, but hierarchy, readable tables and reversible controls matter more than decorative cards.
- Buyer, seller and admin navigation must remain distinct. Never make one Telegram identity silently switch roles or expose another role's data.

## Workflow

1. Identify the user role, route, task and data shown. Inspect the existing page before proposing new visual language.
2. State a compact plan: palette, typography hierarchy, alignment, primary action and responsive behavior.
3. Compare the plan with the actual NOMA brief. Remove anything that feels like generic SaaS, glassmorphism or a card-kit default.
4. Reuse existing components and lucide-react. Introduce shadcn/ui primitives only when a real accessibility or interaction gap exists.
5. Build desktop and mobile intentionally; inspect at 1440px and 390px widths at minimum.
6. Check keyboard focus, labels, contrast, empty/loading/error states, overflow and image failures.
7. Take browser screenshots when the environment supports it, critique the actual rendered page, then make a focused refinement pass.
8. Keep data and copy truthful. Do not hide missing inventory behind fake products or replace seller content without authorization.

## Acceptance checklist

- The page's primary action and next step are obvious.
- Navigation is consistent within the same role and separate across roles.
- Product images, price, title, options and availability have a clear hierarchy.
- Empty and error states give a useful next action.
- No duplicated search/category bars at the same breakpoint.
- No horizontal overflow at mobile widths.
- Focus indicators and reduced-motion behavior remain intact.
- New dependencies are justified by a real requirement and a measurable benefit.
