# AGENTS.md

## Engineering objective

Deliver the smallest correct, maintainable implementation of the approved requirements. Preserve existing guarantees. Prefer simple designs and observable results over speculative abstractions.

The human owns product scope, business rules, consequential design decisions, and integration policy. Agents investigate, propose, and execute within approved boundaries. Evidence establishes correctness, not permission to merge.

## Work boundaries

- Keep planning separate from implementation. For substantive features, obtain approval for product scope, applicable architecture, experience and specification, program design, and the ticket plan. Reuse applicable approved decisions. Do not repeat gates without cause.
- Implement only authorized work. Factory execution requires an approved issue, consistent applicable engineering and UI baseline, satisfied dependencies, and explicit dispatch authorization. A small direct edit does not require a fabricated epic or backlog.
- Stop affected work if an approved requirement, design decision, or execution boundary must change. Explain the conflict and return to the relevant approval gate.
- Preserve unrelated changes. Do not expand scope, invent requirements, or introduce infrastructure without a demonstrated need.

## Authoritative context

Read the records relevant to the task, not the entire documentation tree.

| Record | Use |
|---|---|
| `README.md` | Project overview and setup |
| `SPEC.md` and linked `docs/specifications/` | Normative behavior and conformance |
| Public schemas / protocol contracts | Canonical interface syntax |
| `ARCHITECTURE.md` | System design and implementation status |
| Token/component source and Storybook (UI) | Actual styling, component contracts and rendered evidence |
| Adopted standards snapshot | General and language-specific engineering rules |
| `docs/adr/` | Architectural decisions |
| Issue tracker | Approved epics, tickets, program design, and dependencies |
| `REVIEW.md` | Required verification and its rationale |
| `.factory/policy.yaml` | Review routing and execution limits |

Use stable identifiers, exact approved snapshots and scoped traceability. Check reference integrity, semantic compatibility and material changes before approval, dispatch, review, and merge. Resolve contradictions at their canonical owner. Hold affected work until coordinated changes and approvals are valid. Do not invent new specs for a trivial change. Do not treat issue closure, mutable labels, or chat history as proof of approval or integration. Record durable decisions and evidence at work boundaries. Do not maintain duplicate specifications.

## Skill selection

Use the installed skill for the authorized activity. Follow its required references and completion criteria. Respect harness invocation restrictions. When a required skill cannot run, report the blocker rather than silently substituting a weaker process.

| Activity | Skill |
|---|---|
| Decide next activity or ask about capabilities | `advise-workflow` |
| Initialize, configure or audit repository tooling | `setup-repository` |
| Investigate evidence and standards | `research` |
| Establish business requirements | `discover-requirements` |
| Design system architecture and ADRs | `design-architecture` |
| Design user journeys and interactions | `design-experience` |
| Develop visual rules and reusable components | `design-system` |
| Define normative system behavior | `define-specification` |
| Define capability scope | `define-epic` |
| Design files, signatures, flows, and tests | `design-program` |
| Define and consolidate vertical slices | `define-tickets` |
| Execute an authorized issue batch | `software-factory` |
| Implement one approved ticket | `implement-ticket` |
| Independently verify a change | `verify-change` |
| Create or update documentation | `maintain-documentation` |
| Establish a formal property check | `create-formal-verification` |
| Restore formal verification correspondence | `maintain-formal-verification` |
| Assess the review route | `assess-change-risk` |
| Apply engineering rules | `engineering-standards` |
| Apply Python rules | `python-standards` |

Use `first-principles` and `show-me` when available and useful. Do not load all skills for every task.

### Application development skills

Load a technology-specific skill only when its trigger matches the code, tests, or configuration you are implementing, reviewing, debugging, or setting up. Evaluate each skill independently, even within the same library. Use the selected guidance within the approved engineering baseline and UI foundation.

| Activity | Skill |
|---|---|
| Apply or review adopted TypeScript conventions for architecture, typing, and runtime validation | [`typescript-standards`](.agents/skills/typescript-standards/SKILL.md) |
| Write or review React and Next.js code for performance, including data fetching and bundle size | [`vercel-react-best-practices`](.agents/skills/vercel-react-best-practices/SKILL.md) |
| Find, add, customize, or compose shadcn/ui components, or work with registries and presets | [`shadcn`](.agents/skills/shadcn/SKILL.md) |
| Compose or test UI SDK components | [`ui-sdk`](.agents/skills/ui-sdk/SKILL.md) |
| Build, update, document, or review components, compositions, and stories in Storybook | [`storybook`](.agents/skills/storybook/SKILL.md) |
| Build accessible UI components or work with design tokens and component documentation | [`building-components`](.agents/skills/building-components/SKILL.md) |
| Design reusable React component APIs or refactor component composition and shared state | [`vercel-composition-patterns`](.agents/skills/vercel-composition-patterns/SKILL.md) |
| Verify changed Next.js behavior with a running development server and compatible browser tooling | [`next-dev-loop`](.agents/skills/next-dev-loop/SKILL.md) |
| Audit UI accessibility, usability, or conformance with Vercel’s Web Interface Guidelines | [`web-design-guidelines`](.agents/skills/web-design-guidelines/SKILL.md) |
| Automate or debug a real browser flow from the terminal with the Playwright CLI | [`playwright`](.agents/skills/playwright/SKILL.md) |
| Write or run Vitest unit and integration tests, fixtures, mocks, or coverage | [`vitest`](.agents/skills/vitest/SKILL.md) |
| Provide security best-practice guidance, a security review, or secure-by-default coding help when explicitly requested for JavaScript, TypeScript, Python, or Go | [`security-best-practices`](.agents/skills/security-best-practices/SKILL.md) |
| Configure or troubleshoot Turborepo task pipelines, caching, package boundaries, or CI | [`turborepo`](.agents/skills/turborepo/SKILL.md) |

| Technology and relevant work | Skill |
|---|---|
| Better Auth scaffolding, providers, adapters, or sessions | [`create-auth`](.agents/skills/create-auth/SKILL.md) for scaffolding. [`better-auth-best-practices`](.agents/skills/better-auth-best-practices/SKILL.md) for configuration and integration. |
| Better Auth security controls | [`better-auth-security-best-practices`](.agents/skills/better-auth-security-best-practices/SKILL.md) |
| Better Auth credential, organization, or MFA flows | [`email-and-password-best-practices`](.agents/skills/email-and-password-best-practices/SKILL.md) for credentials. [`organization-best-practices`](.agents/skills/organization-best-practices/SKILL.md) for the organization plugin. [`two-factor-authentication-best-practices`](.agents/skills/two-factor-authentication-best-practices/SKILL.md) for the two-factor plugin. |
| React Flow nodes, edges, layout, or viewport behavior | [`react-flow`](.agents/skills/react-flow/SKILL.md) for implementation. [`react-flow-code-review`](.agents/skills/react-flow-code-review/SKILL.md) for review. |
| Zod schemas, parsing, or validation errors | [`zod`](.agents/skills/zod/SKILL.md) |
| Drizzle schema or query code, including tables, indexes, relations, joins, and inferred types | [`drizzle`](.agents/skills/drizzle/SKILL.md) within the approved database and migration conventions. |
| URL query state implemented with nuqs | [`nuqs`](.agents/skills/nuqs/SKILL.md) |
| TanStack project scaffolding, package tooling, or developer panels | [`tanstack-cli`](.agents/skills/tanstack-cli/SKILL.md) for scaffolding. [`tanstack-config`](.agents/skills/tanstack-config/SKILL.md) for package tooling. [`tanstack-devtools`](.agents/skills/tanstack-devtools/SKILL.md) for developer panels. |
| TanStack data fetching, reactive collections, or state stores | [`tanstack-query`](.agents/skills/tanstack-query/SKILL.md) for server state. [`tanstack-db`](.agents/skills/tanstack-db/SKILL.md) for reactive collections. [`tanstack-store`](.agents/skills/tanstack-store/SKILL.md) for reactive state stores. |
| TanStack forms, data tables, or virtualized lists | [`tanstack-form`](.agents/skills/tanstack-form/SKILL.md) for forms. [`tanstack-table`](.agents/skills/tanstack-table/SKILL.md) for table state. [`tanstack-virtual`](.agents/skills/tanstack-virtual/SKILL.md) for virtualization. |
| TanStack AI SDK integration or Pacer scheduling | [`tanstack-ai`](.agents/skills/tanstack-ai/SKILL.md) for model calls, streaming, or tool calling. [`tanstack-pacer`](.agents/skills/tanstack-pacer/SKILL.md) for throttling, debouncing, queues, or batching. |

## Engineering standards

Use `engineering-standards` during architecture, program design, implementation and review. Use `typescript-standards` for TypeScript code in the first operational slice and `python-standards` for affected Python code. For other languages use the adopted general standards and project conventions. Load only applicable references. Adopt or change standards through existing architecture and baseline approval. Do not silently migrate legacy code or use an unapproved skill revision. Escalate material conflicts. Independently verify applicable rules and actual check results.

Adoption for the first operational slice:

- General profile: `engineering-standards`.
- Language profile and scope: `typescript-standards` for new TypeScript web and worker code. Apply the general profile's frontend reference to the workspace UI.
- Standards snapshot: SHA-256 `2e02e07dae2a17600eb8fa6c934b905d23a16e95429a6ae876b09f2a0e6f0e29` for the path-sorted file hash manifest of both profile directories. Applicable Software Factory and repository setup references retain their content at Git revision `585021a08441aa095cfb8352e48557591b516303`.
- Material exceptions: None within the approved slice.

The product owner approved this adoption for the first operational slice.

## Implementation and verification

- Follow approved architecture, public contracts, and repository conventions. Deliver working vertical slices. Use behavior-driven tests and the smallest sufficient implementation.
- Use the actual repository build, test, lint, and verification commands. Do not invent commands or check results. Record unavailable checks and their reasons.
- Preserve acceptance criteria, security boundaries, and business invariants. Never weaken tests or controls to obtain a pass. Check documentation impact and affected formal properties.
- Verify the exact candidate revision against the approved specification independently as required by `REVIEW.md`. Validate integrated intended workflows separately from conformance. Use fresh review contexts when supported. Distinguish a candidate, verified change, integrated change, and accepted outcome.

## Review and execution policy

Use the approved `.factory/policy.yaml` from the trusted base. If it is missing, offer the factory template. Obtain approval before setup or modification. Do not overwrite existing policy.

Respect execution budgets across retries and restarts. Escalate exhausted budgets, repeated failures, material uncertainty, or missing required evidence.

Do not approve your own work, bypass branch protection, or grant merge authority to a model. Keep gate credentials and trusted controls separate from worker execution. If enforcement is absent, block unattended integration. Publication, dispatch, merge, and deployment require their respective authorization.

## Documentation and communication

Apply the factory writing standard and ASD-STE100 guidance. Do not claim compliance without verification. Use Diátaxis for reader-facing documentation. Keep requirements, ADRs, and specifications in their own formats. Do not rewrite approved requirements to match defective code.

Lead with the result. Use concise tables, diagrams, and simple examples where they improve understanding. During discovery and design, ask one consequential question at a time. Report decisions, evidence, limitations, and the next required action. Do not report unverified work as complete.

## Experience and design system (UI only)

Use `design-experience` for material UX decisions and `design-system` for material visual rules or component foundation. Read the applicable UI requirements in `SPEC.md` and inspect the relevant tokens, components, and stories before UI work. Reuse the approved UI foundation; propose shadcn/ui and Storybook for new compatible React frontends. Do not install or update specialist skills without authorization. Keep prototypes isolated, and obtain production authorization before promotion. Verify actual rendered behavior, accessibility, consistency and applicable integrated tasks. Do not refresh visual baselines to conceal regressions. Use the shared experience contract; skip these activities for non-UI work.

Storybook is the working catalog for the Narys design system and component library. Apply this order to every production UI change, including new states, variants, and compositions.

1. **Start with shadcn/ui.** Check the app's installed components and the official shadcn registry for the required behaviour. Reuse, compose, or adapt shadcn components with the approved tokens. Use a custom component only when no shadcn component or composition can provide the core behaviour. Explain that exception in the PR and use shadcn for suitable controls and surfaces around it.
2. **Build and verify in Storybook first.** Use the `storybook` and `shadcn` skills for the relevant work. Add or update a story that demonstrates the changed behaviour, including a composition story when it depends on multiple components. Reuse an existing story when it already covers the exact state and behaviour. Render and exercise it before wiring the change into the app.
3. **Integrate and compare before review.** Use the same shared component source, theme, and styles in both. Compare the changed state and interaction in the running app with the story, then link both in the PR. Keep stories, fixtures, and archived explorations outside production imports. [Storybook workflow](.agents/skills/design-system/references/storybook-workflow.md#2-storybook-first-implementation) · [UI review](.agents/skills/software-factory/references/ui-verification.md#storybook-to-app-comparison-before-review)

## Repository-specific configuration

The pnpm and Turborepo workspace contains the Next.js application at `apps/narys`, Storybook at `apps/storybook`, and their shared UI at `packages/ui`. The shadcn UI SDK Lyra preset owns new components in `packages/ui/src/components`. Existing components live under `packages/ui/src/legacy`. Both apps consume UI through the `@narys/ui` package exports. Run `pnpm --filter @narys/storybook dev` to open the catalog.

The analysis service lives in `apps/worker` with its own image. It shares workspace contracts and PostgreSQL persistence with the web application through `packages/shared`. [Worker setup](apps/worker/README.md) · [PostgreSQL operations](docs/how-to/postgresql.md)

The projection engine, wire schemas, and reference verification live in `packages/projection`. Run `pnpm --filter @narys/projection test` to verify its pinned contracts and fixtures. [Projection package](packages/projection/README.md)

Run `pnpm install --frozen-lockfile` at the root. Use `pnpm test`, `pnpm test:integration`, `pnpm test:browser`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries`, and `pnpm format:check` for application verification. `pnpm test:browser:install` installs the local Chromium dependency. See the [starter instructions](README.md#run-the-application-starter) for local settings, migrations, and `pnpm dev`.

Use `setup-repository` for authorized governance or tooling setup; use audit for read-only inspection. Verify actual local commands, CI results and remote controls. Initialization does not establish factory readiness. Do not silently overwrite existing settings or weaken checks. Use existing project instructions and verified tooling. When establishing the project, record the actual setup and verification commands and any local conventions here or in the appropriate scoped `AGENTS.md`. Keep this file current and concise. Do not duplicate skill procedures, policy values, or architecture details.
