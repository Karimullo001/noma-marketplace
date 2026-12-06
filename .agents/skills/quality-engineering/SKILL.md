# NOMA Quality Engineering Workflow

Use this as the default review and verification workflow for NOMA. Preserve the existing Next.js 14, React, Tailwind, Supabase and Vercel architecture unless a documented defect requires a change.

## Selected tools and boundaries

- Context7: use the official Context7 MCP for current Next.js, Supabase and library documentation when the coding environment has it configured. Do not invent API signatures from memory.
- GitHub MCP: inspect commits, workflows, branches and repository content; work in a branch or a single atomic commit and verify the head SHA after writing.
- Supabase MCP: inspect schema, RLS, migrations and advisors read-only first. Validate SQL on a non-production database before production. Never weaken RLS to make an API call pass.
- Playwright: use browser automation for desktop and mobile routes, console errors, failed requests, broken images, horizontal overflow, and high-value user flows. Use synthetic accounts/data in test environments; do not create test orders or reviews in production.
- Repomix: use a temporary repository pack for broad architecture review; exclude environment files, credentials, tokens, user uploads and generated build output.
- Serena: use LSP-backed symbol and reference navigation when installed; otherwise use GitHub code search and TypeScript tooling.
- Spec Kit, Superpowers and Task Master: use for larger scoped work (specification, dependency-aware task breakdown, and test-first execution). They are development workflow tools, not NOMA runtime dependencies.
- shadcn/ui and Lucide: prefer accessible primitives and the existing lucide-react package. Reuse existing NOMA components before introducing another component system.
- Frontend design skill: prioritize hierarchy, whitespace, typography, predictable states and real product photography. Preserve NOMA's neutral luxury-casual direction.
- Optional visual tools: Figma Context MCP requires an actual Figma file; Onlook and Penpot are design surfaces, not app dependencies. tldraw/make-real was archived at the audit date, so do not select it for new work.
- Do not add by default: Magic UI, Motion, React Three Fiber, ImageReward or aesthetic-predictor models. Add them only when a concrete screen requirement justifies bundle weight, runtime cost, licensing review and a measurable improvement.

## Release gates

1. Confirm the affected route and user role.
2. Reproduce the defect before changing code.
3. Add a focused regression test.
4. Check ownership and authorization at both API and RLS layers.
5. Verify loading, empty, success and failure states.
6. Run npm run typecheck, npm test, npm run lint and the relevant Playwright suite.
7. Review the diff for secrets, PII, accidental migrations and unrelated refactors.
8. Deploy only after CI passes; then verify the exact production deployment and monitor runtime errors.
