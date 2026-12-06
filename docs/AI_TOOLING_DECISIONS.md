# NOMA AI Development Tooling Decisions

Reviewed on 2026-12-06 for the NOMA Next.js 14 / React / Tailwind / Supabase / Vercel codebase.

## Principle

These repositories are development tools, not application features. Do not add MCP servers, coding agents, Python models or design editors to the production JavaScript bundle. Choose the smallest reliable tool that fits the task. Prefer the official maintainer's current repository over a fork, renamed repository or archived project.

## Use / preferred

| Need | Preferred tool | NOMA decision |
|---|---|---|
| Current framework documentation | https://github.com/upstash/context7 | Use for fresh Next.js, React and library docs when configured in the coding agent. Documentation lookup only; no runtime dependency. |
| Supabase schema, SQL and RLS | https://github.com/supabase/mcp | Prefer the official Supabase MCP. The connected Supabase tools already provide project/schema/SQL access here. Inspect RLS first; never relax it to make a test pass. |
| GitHub, PRs and CI | https://github.com/github/github-mcp-server | Use the official GitHub integration already connected in this workspace. Avoid a duplicate server unless a separate local client needs one. |
| Browser testing | https://github.com/microsoft/playwright-mcp and https://playwright.dev | Prefer Playwright tests for deterministic user journeys; use MCP for exploratory browser sessions and accessibility snapshots. Check desktop/mobile, console errors, failed requests and broken images. |
| Code review workflow | https://github.com/anthropics/skills and official Claude plugins | Apply frontend-design, test-analysis, silent-failure and security-review checklists. Upstream skills are guidance for a coding agent, not app dependencies. |
| Distinctive UI guidance | .agents/skills/frontend-design/SKILL.md | NOMA-specific adaptation of the Anthropic frontend-design skill. |
| NOMA quality gates | .agents/skills/quality-engineering/SKILL.md | Role, data, security, test and release checklist. |

## Select when a task benefits

| Tool | Use case | Guardrail |
|---|---|---|
| https://github.com/oraios/serena | LSP-backed symbol/reference navigation in large refactors | Serena is GPL-3.0-or-later at the application level; review licensing before making it a team-wide requirement. |
| https://github.com/yamadashy/repomix | Create an AI-readable repository snapshot for architecture reviews | Exclude environment files, secrets, auth tokens, customer data, uploads, build output and generated files. |
| https://github.com/github/spec-kit | Write a spec and acceptance criteria before large features | Use for multi-route or schema-level work, not a one-line fix. |
| https://github.com/obra/superpowers | TDD, planning and review discipline | Use for multi-step engineering tasks; avoid duplicating the existing release workflow. |
| https://github.com/eyaltoledano/claude-task-master | Break a large PRD into dependent tasks | Adopt only if the team needs a separate task-planning system. |
| https://github.com/affaan-m/everything-claude-code | Optional code/security/architecture agent workflows | Review hooks before enabling. Do not trust arbitrary PostToolUse scripts to run after every file write without inspection. |
| https://github.com/The-PR-Agent/pr-agent | Automated PR review | Repository moved from qodo-ai/pr-agent; use the maintained canonical project if adopting it. |
| https://github.com/browser-use/browser-use | Agentic browser exploration | Playwright is the default for repeatable CI tests; browser-use is optional for exploratory workflows. |
| https://github.com/cline/cline and https://github.com/anomalyco/opencode | Alternative local coding-agent environments | They are alternatives to the current agent, not plugins to NOMA. Do not run two agents concurrently on the same working tree. |
| https://github.com/thedotmack/claude-mem | Persistent coding-agent context | Optional only; do not store secrets, personal data or customer information in agent memory. |

## Design tools: choose by the artifact

| Tool | Good fit | NOMA decision |
|---|---|---|
| https://github.com/GLips/Figma-Context-MCP | Read dimensions, styles and layout from an existing Figma file | Use only when a concrete Figma file/node is supplied or connected. |
| https://github.com/onlook-dev/onlook | Direct visual editing of a running React app | Optional visual editor; changes still require code review, tests and diff review. |
| https://github.com/abi/screenshot-to-code | Rebuild a supplied screenshot as a starting point | Use as a prototype aid, never treat generated code as production-ready without accessibility and behavior review. |
| https://github.com/penpot/penpot | Open-source vector design and prototyping | Suitable if the team chooses Penpot as its design source of truth. |
| https://github.com/shadcn-ui/ui | Accessible, composable UI primitives | Add selectively. NOMA already has Tailwind and reusable components; avoid wholesale migration. |
| https://github.com/lucide-icons/lucide | Consistent icons | Already covered by the existing lucide-react dependency. |
| https://github.com/magicuidesign/magicui and https://github.com/motiondivision/motion | Purposeful micro-interactions | Do not add as decoration; justify bundle weight and motion/accessibility impact first. |
| https://github.com/pmndrs/react-three-fiber | Real 3D product visualization | Not appropriate for ordinary catalog cards; only use when real 3D assets and a product requirement exist. |
| https://github.com/style-dictionary/style-dictionary | Cross-platform design tokens | Consider only when Web and native clients need a shared token source; Tailwind tokens are currently sufficient. |
| https://github.com/christophschuhmann/improved-aesthetic-predictor and https://github.com/THUDM/ImageReward | Optional image-quality experiments | Offline evaluation only when real candidate images are supplied; never replace human product-content QA. |
| https://github.com/tldraw/make-real | Sketch-to-interface experiment | Archived; do not select for new work. |

## Renamed or superseded references

- Supabase's maintained MCP is https://github.com/supabase/mcp; do not install the obsolete supabase-community/supabase-mcp path.
- OpenCode's current repository is https://github.com/anomalyco/opencode, not the old sst/opencode path.
- The Qodo community PR Agent repository is https://github.com/The-PR-Agent/pr-agent, not the former qodo-ai/pr-agent path.
- Style Dictionary's current repository is https://github.com/style-dictionary/style-dictionary, not the old amzn/style-dictionary path.
- tldraw/make-real is archived.

## Never

- Never install all listed tools just because they appear in a tool list.
- Never include AI coding agents, MCP servers, image evaluators or design editors in NOMA's customer-facing runtime.
- Never run unreviewed shell hooks, auto-deploy scripts or destructive database actions on production.
- Never create test orders, reviews, payments or customer accounts in production.
- Never let an AI design tool invent products, ratings, reviews, seller details or delivery claims.
