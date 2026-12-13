# AGENTS.md

## Engineering objective

Deliver the smallest correct, maintainable implementation of the approved requirements. Preserve existing guarantees. Prefer simple designs and observable results over speculative abstractions.

The human owns product scope, business rules, consequential design decisions, and integration policy. Agents investigate, propose, and execute within approved boundaries. Evidence establishes correctness, not permission to merge.

## Work boundaries

- Establish approved product scope, the relevant technical design, and acceptance checks before substantive implementation. Reuse applicable approved decisions.
- Work within task authorization. Return to the decision owner if an approved requirement, design decision, or execution boundary must change.
- Preserve unrelated work. Keep changes and verification proportional to the approved scope.

## Authoritative context

Read the records relevant to the task, not the entire documentation tree.

| Record | Use |
|---|---|
| `README.md` | Project overview and setup |
| `GLOSSARY.md` | Repository terminology |
| Public schemas / protocol contracts | Canonical interface syntax |
| `ARCHITECTURE.md` | System design and implementation status |
| Token/component source and Storybook (UI) | Actual styling, component contracts and rendered evidence |
| Project skills and `skills-lock.json` | Engineering standards and pinned skill revisions |
| `docs/adr/` | Architectural decisions |
| Issue tracker | Approved work, acceptance criteria, and dependencies when applicable |
| `REVIEW.md` | Required verification and its rationale |

Use stable identifiers and scoped traceability for approved work. Check reference integrity, semantic compatibility, and material changes before review and integration. Resolve contradictions at their canonical owner. Record durable decisions and evidence at work boundaries. Keep routine edits in the existing workflow.

## Skill selection

Use the repository-local skill when its applicability matches the task. Use the engineering standards below as the default for software development and load the specialist references needed for the task.

| Activity | Skill |
|---|---|
| Design architecture, interfaces, state transitions, or a substantial implementation change | [`technical-design`](.agents/skills/technical-design/SKILL.md) |
| Investigate uncertain, intermittent, or recurring defects | [`debugging`](.agents/skills/debugging/SKILL.md) |
| Verify actual behavior through a supported UI, API, CLI, or other application interface | [`application-verification`](.agents/skills/application-verification/SKILL.md) |
| Establish or maintain a formal property, model, proof, or correspondence check | [`formal-verification`](.agents/skills/formal-verification/SKILL.md) |
| Exercise real code using generated inputs or operation sequences | [`property-based-verification`](.agents/skills/property-based-verification/SKILL.md) |
| Manage the location, authority, retention, or handoff of engineering evidence | [`engineering-artifact-management`](.agents/skills/engineering-artifact-management/SKILL.md) |
| Record a material agent-assisted engineering deviation when explicitly requested | [`engineering-feedback`](.agents/skills/engineering-feedback/SKILL.md) |
| Investigate a domain or engineering question using standards and primary sources | [`research`](.agents/skills/research/SKILL.md) |

Use `first-principles` and `show-me` when available and useful.

### Narys product and evaluation skills

| Activity | Skill |
|---|---|
| Investigate a pinned source repository in the Narys extraction workflow | [`extract-semantic-model`](.agents/skills/extract-semantic-model/SKILL.md) |
| Develop or validate a Narys ontology module | [`develop-ontology`](.agents/skills/develop-ontology/SKILL.md) |
| Author, review, or register an evaluation case | [`design-evaluation-case`](.agents/skills/design-evaluation-case/SKILL.md) |
| Check Narys workspace disclosure, publication, recovery, or map continuity | [`verify-workspace-properties`](.agents/skills/verify-workspace-properties/SKILL.md) |

For the correspondence and drift step in `verify-workspace-properties`, use `formal-verification` and its [maintenance guidance](.agents/skills/formal-verification/references/verification-maintenance.md). Follow [the evaluation workspace instructions](apps/evals/AGENTS.md) for dataset scope and authorization.

### Application development skills

Load a technology-specific skill only when its trigger matches the code, tests, or configuration you are implementing, reviewing, debugging, or setting up. Evaluate each skill independently, even within the same library. Use the selected guidance within the approved architecture and UI foundation.

| Activity | Skill |
|---|---|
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

Apply [`general-engineering-standards`](.agents/skills/general-engineering-standards/SKILL.md) when designing, implementing, refactoring, reviewing, debugging, or verifying software. Also apply [`typescript-engineering-standards`](.agents/skills/typescript-engineering-standards/SKILL.md) for TypeScript and TSX and [`python-engineering-standards`](.agents/skills/python-engineering-standards/SKILL.md) for Python work.

The project copies come from [matejpalenik/skills at 18f4c3dcb92b](https://github.com/matejpalenik/skills/tree/18f4c3dcb92b0d9efe344ba7b95930332da51d3bc64ce4ea41d9afa6692bb576). The [skill lockfile](skills-lock.json) checks exact file content from `main` for compatibility with the Skills CLI. Follow Narys's approved contracts, ADRs, executable checks, and established conventions for the affected code. Apply the standards within the authorized change and report material conflicts or migrations that need a separate decision.

## Implementation and verification

- Follow approved architecture, public contracts, and repository conventions. Use behavior-driven tests and the smallest sufficient implementation.
- Use the actual repository build, test, lint, and verification commands. Do not invent commands or check results. Record unavailable checks and their reasons.
- Preserve acceptance criteria, security boundaries, and business invariants. Never weaken tests or controls to obtain a pass. Check documentation impact and affected formal properties.
- Verify the candidate revision against approved behavior and the applicable checks in [`REVIEW.md`](REVIEW.md). Validate the integrated workflow through its supported interface when applicable. Use an independent review when required.

## Review and execution policy

Follow [`REVIEW.md`](REVIEW.md) for candidate evidence and review. Keep verification and merge authorization separate. Respect branch protection and required checks. Keep review and merge credentials separate from candidate execution. Publication, dispatch, merge, and deployment require their respective authorization.

## Documentation and communication

Use ASD-STE100 guidance for technical writing. Do not claim compliance without verification. Use Diátaxis for reader-facing documentation. Keep requirements, ADRs, and specifications in their own formats. Do not rewrite approved requirements to match defective code.

Keep [GLOSSARY.md](GLOSSARY.md) current as the reference for terminology used in Narys and its codebase. Add or update definitions whenever you encounter a term that would help someone understand the repository.

Write engineering issues with the [engineering issue template](.github/ISSUE_TEMPLATE/spec.md) and follow the [issue-authoring guidance](.github/ISSUE_AUTHORING.md).

Use the [pull request template](.github/pull_request_template.md) and [PR authoring guidance](.github/PULL_REQUEST_AUTHORING.md) to report delivery and its evidence.

Lead with the result. Use concise tables, diagrams, and simple examples where they improve understanding. During discovery and design, ask one consequential question at a time. Report decisions, evidence, limitations, and the next required action. Do not report unverified work as complete.

## Experience and design system (UI only)

For material UX decisions, resolve user journeys, interaction states, and visual direction with the user. Read the approved UI requirements for the work and inspect the relevant tokens, components, and stories. Reuse the approved UI foundation. Keep prototypes isolated and obtain authorization before promoting them to production. Verify rendered behavior, accessibility, consistency, and integrated tasks. Preserve approved visual baselines and review intentional changes.

Storybook is the working catalog for the Narys design system and component library. Apply this order to every production UI change, including new states, variants, and compositions.

1. **Start with shadcn/ui.** Check the app's installed components and the official shadcn registry for the required behaviour. Reuse, compose, or adapt shadcn components with the approved tokens. Use a custom component only when no shadcn component or composition can provide the core behaviour. Explain that exception in the PR and use shadcn for suitable controls and surfaces around it.
2. **Build and verify in Storybook first.** Use the `storybook` and `shadcn` skills for the relevant work. Add or update a story that demonstrates the changed behaviour, including a composition story when it depends on multiple components. Reuse an existing story when it already covers the exact state and behaviour. Render and exercise it before wiring the change into the app.
3. **Integrate and compare before review.** Use the same shared component source, theme, and styles in both. Compare the changed state and interaction in the running app with the story, then link both in the PR. Keep stories, fixtures, and archived explorations outside production imports. [UI review](REVIEW.md#ui-verification-when-applicable)

## Repository-specific configuration

The pnpm and Turborepo workspace contains the Next.js application at `apps/narys`, Storybook at `apps/storybook`, and their shared UI at `packages/ui`. The shadcn UI SDK Lyra preset owns new components in `packages/ui/src/components`. Existing components live under `packages/ui/src/legacy`. Both apps consume UI through the `@narys/ui` package exports. Run `pnpm --filter @narys/storybook dev` to open the catalog.

The analysis service lives in `apps/worker` with its own image. It shares workspace contracts and PostgreSQL persistence with the web application through `packages/shared`. [Worker setup](apps/worker/README.md) · [PostgreSQL operations](docs/how-to/postgresql.md)

The projection engine, wire schemas, and reference verification live in `packages/projection`. Run `pnpm --filter @narys/projection test` to verify its pinned contracts and fixtures. [Projection package](packages/projection/README.md)

Run `pnpm install --frozen-lockfile` at the root. Use `pnpm test`, `pnpm test:integration`, `pnpm test:browser`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries`, and `pnpm format:check` for application verification. `pnpm test:browser:install` installs the local Chromium dependency. See the [starter instructions](README.md#run-the-application-starter) for local settings, migrations, and `pnpm dev`.

## Code Review Rules

Review changes against the approved requirements, applicable architectural
decisions, public contracts, and acceptance criteria. Consult REVIEW.md
for the relevant verification expectations.

Prioritize correctness, security, data integrity, and architectural
guarantees. Report concrete, consequential defects introduced or exposed
by the change.

### Evidence and semantic correctness

- Flag claims that can be admitted or presented without evidence that
  supports their actual meaning. A valid source reference alone does
  not establish semantic correctness.
- Preserve the distinction between observed facts, inferred behaviour,
  human rationale, and deployment evidence.
- Preserve uncertainty and incomplete coverage. Missing evidence must
  not silently become evidence of absence.

### Authorization and isolation

- Check authorization across the complete data path, including
  extraction, external model requests, persistence, cached results,
  historical revisions, evidence retrieval, and projections.
- Flag disclosure or processing outside the authorized repository,
  workspace, revision, or investigation scope.

### Publication and consistency

- Preserve immutable snapshot identity, revision provenance, atomic
  publication, and contiguous map advancement.
- Check retries, duplicate delivery, concurrent operations, partial
  failure, and recovery for incorrect or irreversible state changes.
- Ensure optimized and bounded reads preserve the observable semantics
  of the canonical implementation.

### Verification integrity

- Flag changes that weaken existing guarantees, bypass validation,
  invalidate protected evaluation cases, or make tests pass by
  changing expected behaviour without an approved requirement.
- Identify missing regression coverage when a concrete failure scenario
  demonstrates a material correctness risk.

### Review quality

- Explain the triggering conditions, affected behaviour, and consequence
  of each finding. Cite the applicable requirement or architectural
  decision when available.
- Prefer a concrete counterexample over speculative concerns.
- Avoid stylistic preferences, unrelated refactoring suggestions,
  speculative extensibility, and checks already enforced by CI.