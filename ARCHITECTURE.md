# Narys architecture

## 1. Overview

The current application uses one canonical SIR snapshot per admitted repository revision, a shared projection canvas, and one managed Codex session per revision. SQLite keeps verified GitHub branch intervals and the last admitted workspace snapshot. The implementation report records the supported contracts and the remaining differences from the approved V1 specification and managed-extraction design. [Canonical backend implementation](docs/sir/backend-implementation.md) · [Managed extraction](docs/adr/adr-0022-managed-codex-extraction.md) · [Repository-wide analysis](docs/adr/adr-0023-repository-index-and-semantic-extraction.md)

Specification handoff approval: The product owner approved the original architecture draft as the basis for the V1 specification on November 27, 2026. The reviewed snapshot has SHA-256 `34d1bf2b2481f64b1bf33c80bd20b5d707c79ac2e7a62ca78fbde3fef7f890c9`. ADR-0017 and ADR-0018 record later approved directions. [Original reviewed snapshot](docs/approvals/architecture-34d1bf2b2481.snapshot) · [Approved V1 specification](SPEC.md)

Narys builds a starting architecture map for an authorized GitHub repository and automatically publishes supported changes after merges. Engineers can inspect the code that supports each claim, available rationale, and separately sourced deployment evidence. The repository can be public or private. Each workspace scopes access and maps to its own repository and tracked branch. [Automated map requirement](docs/requirements/v1-automated-map.md) · [Repository scope decision](docs/adr/adr-0023-repository-index-and-semantic-extraction.md)

## 2. Architecture drivers

| Source | Driver | Design implication |
|---|---|---|
| REQ-001, UX-001, UX-005, [ADR-0023](docs/adr/adr-0023-repository-index-and-semantic-extraction.md) | Architecture-changing merges in the tracked repository trigger an update. | Evaluate changes at identifiable revisions independently of authorship. Surface incomplete evidence and keep processing while the workspace is closed. |
| REQ-002 | Engineers inspect the recorded reason or recognize its absence. | Retain a reference to the rationale record with each displayed explanation. Keep the reason attributable independently of the code observation. |
| REQ-003 | Deployment can be established separately from merge. | Associate deployment evidence with the observed environment and revision. Keep merge processing independent of deployment evidence. |
| REQ-004, UX-008, [ADR-0023](docs/adr/adr-0023-repository-index-and-semantic-extraction.md) | A maintainer connects a repository and Narys generates its source-backed map. | Inventory the repository at a pinned revision and analyze supported scopes. Keep the revision and evidence available on the canvas. |
| REQ-005, [public demo release](docs/requirements/v1-public-narys-demo.md) | A visitor can follow the real Narys map and merged changes without signing in. | Keep the public view limited to intentionally published records and preserve signed-in maintenance. |
| UX-003 | The full-screen canvas remains the project surface while engineers inspect recent merges and PR details. | Keep the selected revision, change, and map in one browser workspace. Read the same underlying records in the canvas and its overlays. |

### Applicable engineering standards

Use the adopted general, frontend, and TypeScript engineering standards recorded in AGENTS.md. Use one domain boundary for the living architecture. Keep it independent of the UI and GitHub, SQLite, and model adapters. Separate setup and ingestion commands from workspace reads. Both use the same store. [Standards adoption](AGENTS.md#engineering-standards)

Use pnpm workspaces and Turborepo, with the Next.js application under `apps/narys/`. The production app uses the root pnpm lockfile and Node.js version. Use the same build and check commands locally and in GitHub Actions. Use Vitest for unit and integration tests, including real SQLite transactions. Use Playwright Test for the integrated browser journey and Storybook for component verification. Apply the adopted TypeScript, lint, build, and dependency checks. [Starter commands](README.md#run-the-application-starter) · [Canvas foundation](docs/adr/adr-0015-v1-canvas-foundation.md)

## 3. System context (C4 L1)

```mermaid
---
title: C4 L1 · Narys pilot system context
---
flowchart LR
    maintainer["Maintainer<br/>Person · connects a repository"]
    engineer["Engineer<br/>Person · follows merged changes"]
    visitor["Public visitor<br/>Person · explores published Narys map"]
    narys["Narys<br/>Software system · living architecture workspace"]
    github["GitHub<br/>External software system · repository and delivery records"]
    model["OpenAI managed Codex<br/>External service · Agents API and hosted sandbox"]
    maintainer -->|"Configures workspace scope · HTTPS"| narys
    engineer -->|"Inspects changes and their evidence · HTTPS"| narys
    visitor -->|"Reads explicitly published architecture · HTTPS"| narys
    narys -->|"Reads permitted repository records · GitHub API over HTTPS"| github
    github -->|"Signals pull request merges and branch updates · HTTPS webhook"| narys
    narys -->|"Submits scoped extraction tasks and retrieves artifacts · Agents API"| model
```

The same person may hold both roles. GitHub is the source of record for repository revisions and delivery evidence. Narys owns the map it derives from those revisions. Teams continue to author, merge, and deliver changes through their existing workflows. [ADR-0018](docs/adr/adr-0018-automated-map-publication.md)

## 4. Containers (C4 L2)

```mermaid
---
title: C4 L2 · Approved managed extraction target
---
flowchart LR
    browser["Project workspace<br/>Web application · canvas and inspection controls · React"]
    github["GitHub<br/>External software system · source and evidence"]
    hosted["OpenAI-hosted Codex<br/>External service · bounded extraction sessions"]
    subgraph team["Local Narys environment"]
        service["Narys web process<br/>Server application · workspace requests and webhook intake · Next.js"]
        worker["Analysis worker<br/>Background process · Node.js · indexing and semantic analysis"]
        store[("Narys store<br/>Data store · map, evidence and analysis progress")]
        service -->|"Reads map and records work · persistence adapter"| store
        worker -->|"Claims work and commits verified revisions · persistence adapter"| store
    end
    worker -->|"Submits tasks and recovers results · OpenAI TypeScript SDK"| hosted
    browser -->|"Reads workspace and submits setup choices · HTTPS"| service
    worker -->|"Reads revision evidence and recovers missed merges · GitHub API over HTTPS"| github
    github -->|"Delivers pull request and branch-update events · same HTTPS endpoint"| service
```

| Container | Responsibility | Owns or uses |
|---|---|---|
| Project workspace | Present the map, recent merges, and evidence. Keep the selected revision and overlay state during inspection. | React Flow renders the graph. Use shadcn/ui with Storybook for controls, TanStack Query for protected reads and progress polling, and nuqs for restorable URL state. The workspace owns transient interaction state. [ADR-0015](docs/adr/adr-0015-v1-canvas-foundation.md) |
| Narys web process | Serve the workspace, apply authorized configuration, and record webhook work. | Next.js process. Uses the application rules and server-side access checks. [ADR-0010](docs/adr/adr-0010-v1-application-runtime.md) |
| Analysis worker | Index pinned source, schedule bounded investigations, and publish verified graph revisions. | Node.js process using isolated SCIP indexing and the OpenAI TypeScript SDK. Narys owns durable work and the managed session, turn, and artifact references. [ADR-0022](docs/adr/adr-0022-managed-codex-extraction.md) · [ADR-0023](docs/adr/adr-0023-repository-index-and-semantic-extraction.md) |
| Narys store | Preserve enough project and processing state for revision comparisons, restarts, and recovery. | Canonical home for the automatically built map, with revision and evidence references. SQLite database on a local volume shared by the web and worker processes. [ADR-0011](docs/adr/adr-0011-v1-persistence.md) · [ADR-0018](docs/adr/adr-0018-automated-map-publication.md) |

## 5. Domain and data architecture

Use the connected repository and tracked branch to scope the workspace. Record the initial map with its source revision and keep later revisions available for comparison. An architecture observation concerns a component, responsibility, or relationship at an identifiable revision. Source, rationale, and deployment evidence have separate origins.

### Repository indexing and semantic extraction

1. **Index the pinned repository.** Inventory the complete tracked tree. Discover project boundaries and runtime entry points from source and configuration. Index supported TypeScript projects with SCIP. Record coverage and preserve package and symbol identities across project boundaries.
2. **Analyze scoped workflows.** Use the inventory and index to plan work across the repository. Validate a scoped ontology selection before starting extraction tasks. Managed Codex returns candidate fragments. Narys verifies the evidence, reconciles identities, and publishes admitted claims as one coherent revision graph. [ADR-0023](docs/adr/adr-0023-repository-index-and-semantic-extraction.md)

Partition work by project and source-defined workflow. Follow relevant dependencies across partition boundaries. Use the same graph identities for overview, expansion, and evidence inspection. Derive collapsed relationships from admitted claims. Build and advance the map independently of browser sessions. [ADR-0018](docs/adr/adr-0018-automated-map-publication.md) · [ADR-0023](docs/adr/adr-0023-repository-index-and-semantic-extraction.md)

The opt-in single-session onboarding experiment seals the policy-selected source of each project as a project snapshot. The worker persists the mode at setup and reuses the hosted environment for ontology selection, component inventory, and continuation. A content-addressed work context names pending source, missing evidence roles, and previously checked claims. Each turn has its own correlated submission, result artifact, and verification decisions. The worker journals source uploads before sending them and rechecks authorization when reconciling a lost acknowledgment or replacing an environment. SQLite commits a checked receipt and its next work together. The workspace reads component pages, search hits, and pinned evidence from the selected sealed publication. [Approved experiment](docs/approvals/managed-extraction-issue-12-single-session-121aaea3180d.snapshot) · [Approved repair](docs/approvals/managed-extraction-issue-12-design-33c448628fe9.snapshot)

Check concrete claims in PR descriptions, commit messages, and related records against the source before and after integration. Apply the supported source changes to the map. Surface conflicting evidence as a possible divergence and incomplete evidence as unconfirmed. Keep goals such as improved performance as attributed rationale. [ADR-0008](docs/adr/adr-0008-map-update-evidence.md)

### Evidence publication boundary

Separate the displayed map revision from the before and after revisions of a selected comparison. The worker publishes verified observations with decisive excerpts and pinned GitHub links. The web process resolves evidence within the authorized workspace and requested revision or comparison. A later comparison can use its own evidence while the canvas keeps the last supported repository map. [ADR-0019](docs/adr/adr-0019-revision-bound-evidence.md)

Check artifact structure, approved terms and evidence spans before admission. Check correspondence between the claim and the source using the applicable ontology evidence rule. Preserve unresolved claims and incomplete coverage. Reuse the applicable deterministic checks for explicit calls, declarations, and configuration bindings. [ADR-0020](docs/adr/adr-0020-first-slice-source-checks.md) · [Semantic fragment contract](.agents/skills/extract-semantic-model/references/graph-contract.md)

### Material interfaces

| Boundary | Provider or owner | Consumer | Contract and compatibility |
|---|---|---|---|
| Repository and delivery records | GitHub | Narys application | GitHub's pull request, repository, and deployment contracts. Use GitHub App installation permissions scoped to the connected repository. Check the needed fields and revisions with fixtures. [Pull request API](https://docs.github.com/en/rest/pulls/pulls) · [Deployment statuses API](https://docs.github.com/en/rest/deployments/statuses) · [ADR-0012](docs/adr/adr-0012-github-repository-access.md) |
| Merge signal | GitHub | Narys webhook endpoint | Signed GitHub pull request events. Validate the signature and filter the repository, tracked branch, action, and merged status before accepting work. [Webhook events](https://docs.github.com/en/webhooks/webhook-events-and-payloads#pull_request) · [ADR-0005](docs/adr/adr-0005-merge-detection.md) |
| Branch revision evidence | GitHub | Narys webhook endpoint and reconciliation | Signed target-branch `push` events on the same endpoint as pull request events. Use GitHub commit records to validate the scope and attribution of the transition. [GitHub push event](https://docs.github.com/en/webhooks/webhook-events-and-payloads#push) · [ADR-0009](docs/adr/adr-0009-merged-revision-attribution.md) |
| Workspace reads and setup | Narys application | Project workspace | Better Auth handles GitHub sign-in and sessions. Narys owns server-side role checks for workspace reads and setup. [ADR-0013](docs/adr/adr-0013-workspace-access.md) · [ADR-0018](docs/adr/adr-0018-automated-map-publication.md) |
| Published workspace reads | Narys application | Anonymous visitors | Read-only responses for a deliberately published eligible workspace. Apply eligibility and field selection on the server before serving map or evidence data. [ADR-0017](docs/adr/adr-0017-workspace-publication.md) |
| Revision-bound evidence reads | Living architecture queries in the web process | Canvas and inspector | Resolve the workspace, selected map revision or comparison, and observation together. Apply workspace access and evidence eligibility before returning the referenced evidence. [ADR-0019](docs/adr/adr-0019-revision-bound-evidence.md) |
| Managed extraction | OpenAI Agents API | Narys worker | Use the OpenAI TypeScript SDK to submit a bounded task and retrieve its turn-scoped artifact. Persist work identity and validate evidence before graph publication. [ADR-0022](docs/adr/adr-0022-managed-codex-extraction.md) · [Extraction skill](.agents/skills/extract-semantic-model/SKILL.md) |

## 6. Runtime, deployment, and recovery

Run the Narys web and worker processes locally during development. Keep the OpenAI API credential in worker configuration and outside the hosted task environment. Recover asynchronous sessions from durable work records. Check the exact turn and artifact before admitting a result. Fence stale attempts and commit verified graph publication with its work state. [ADR-0022](docs/adr/adr-0022-managed-codex-extraction.md)

The workspace reads failure details from the same durable work state used by background recovery. A maintainer's retry enters that recovery path for the failed scope and pinned revision. Narys retains admitted findings while recovery runs and applies the same publication checks to the result. [Failure inspection and retry](SPEC.md#6-managed-extraction-amendment)

Signed GitHub App merge and tracked-branch webhooks are the primary triggers. Persist accepted deliveries before acknowledging them. Periodic GitHub history reconciliation recovers missed work using the same records, including local runs without reachable webhook ingress. Reindex impacted projects and invalidate dependent claims, including previously unresolved lookups. Widen the analysis when bindings or configuration change. CI can later supply trusted artifacts at a verified revision. [ADR-0005](docs/adr/adr-0005-merge-detection.md) · [ADR-0012](docs/adr/adr-0012-github-repository-access.md) · [ADR-0023](docs/adr/adr-0023-repository-index-and-semantic-extraction.md)

Use Better Auth with Next.js for GitHub sign-in and its Drizzle adapter for SQLite-backed browser sessions. The application verifies repository eligibility at sign-in and enforces operator-assigned viewer or maintainer access on protected requests. Browser sessions and user authorization stay separate from installation credentials and signed webhook delivery. [ADR-0013](docs/adr/adr-0013-workspace-access.md)

Workspace publication is a standard V1 setting. Every workspace starts private. The operator can enable public reads when the connected repository is public. The same page and workspace data authorization rules apply for the Narys demo and other eligible workspaces. Admit only public evidence to guest responses. The conformance cases cover the default, explicit publication, and withdrawal. [ADR-0017](docs/adr/adr-0017-workspace-publication.md) · [V1 specification](SPEC.md#4-conformance-cases)

The later website presents Narys's live architecture as a deliberately published read-only artifact. Sign-in and the existing workspace permission checks protect write actions. Verify map, comparison, and evidence eligibility before enabling guest reads. [Public walkthrough requirement](docs/requirements/v1-public-narys-demo.md) · [ADR-0013](docs/adr/adr-0013-workspace-access.md) · [ADR-0017](docs/adr/adr-0017-workspace-publication.md)

For a per-merge explanation, identify the target branch revisions immediately before and after the integration. Record signed target-branch updates and pull request events on the same webhook endpoint. Correlate with GitHub PR and commit evidence before attributing a comparison to one PR. When a verified branch comparison supports a map change and the individual PR remains uncertain, report the supported change with its revision evidence and mark the attribution unconfirmed. [Commit comparison API](https://docs.github.com/en/rest/commits/commits#compare-two-commits) · [ADR-0009](docs/adr/adr-0009-merged-revision-attribution.md)

Use one TypeScript application with a Next.js web process and a Node.js worker process from the same release image. The worker reads durable pending work and keeps analysis outside the webhook request. Keep domain operations shared by the two entry points and transport and storage behind adapters. Run specialized Python tooling in a separate container if a demonstrated need arises. [ADR-0010](docs/adr/adr-0010-v1-application-runtime.md)

Use one SQLite database on a local Compose volume shared by the web and worker. Use Drizzle ORM with `better-sqlite3` in persistence adapters. Drizzle Kit generates reviewed SQL under `apps/narys/src/feature/architecture/infrastructure/migrations/sqlite/`. The operator applies migrations before the web and worker start. Record webhook work durably before acknowledgement. Commit published map changes and their corresponding work state together. Use a consistent backup and recover later merges through GitHub reconciliation after restore. [ADR-0011](docs/adr/adr-0011-v1-persistence.md)

## 7. Verification and open design work

| Concern | Evidence now | Next verification |
|---|---|---|
| The pilot team can operate and recover the service | Docker documents single-host Compose deployment and persistence across container replacement using volumes. [Compose deployment](https://docs.docker.com/compose/how-tos/production/) · [Volume lifecycle](https://docs.docker.com/engine/storage/volumes/#a-volumes-lifecycle) | Exercise startup, upgrade, and restore on the pilot host. Verify the workspace resumes from its persisted state and catches up with merges that arrived during downtime. |
| Background work can survive an interrupted publication | A local Node.js and SQLite exercise retained committed pending work after process restart. An interrupted transaction rolled back the observation and completion state together. [ADR-0010](docs/adr/adr-0010-v1-application-runtime.md) | Rehearse web and worker process restarts in Compose. Verify work recovery, consistent publication, and receipt of new webhooks during analysis. |
| The web and worker processes can share a recoverable store | A local two-process SQLite exercise read the committed map during a write, observed serialization of a second write, and restored a backup with consistent map and work state. [ADR-0011](docs/adr/adr-0011-v1-persistence.md) | Repeat on the Compose volume with concurrent webhook receipt, workspace setup, and worker publication. Restore in an isolated instance and check reconciliation. |
| A starting map and merge update have a reference answer | Inspection of Flask PR #4692 established the prior JSON response flow, the provider relationship, and the PR rationale. A syntax-tree check corroborated the real delegation claim and found a mismatch with a synthetic wrong-default claim. [Flask reference case](docs/research/2026-11-27-flask-merge-reference-case.md) | Check that Narys finds the provider wiring across directories, shows the mismatch against source, attributes the rationale, and identifies the missing deployment observation. |
| Revision and rationale can be checked independently | A manual sample of Hermes Agent PR #13347 found the shared `NormalizedResponse` type in merge commit `7ab5eebd0365b2cd69daa489f34a05847da65b2a`. The PR records the reason for introducing the shared response shape before generalizing the adapter. [PR #13347](https://github.com/NousResearch/hermes-agent/pull/13347) · [Source at the merged revision](https://github.com/NousResearch/hermes-agent/blob/7ab5eebd0365b2cd69daa489f34a05847da65b2a/agent/transports/types.py#L49-L60) | Exercise architecture derivation on a real area and a short sequence of qualifying changes. Compare claims with a maintainer's reading of the evidence. Measure correction effort, processing time, and gaps. |
| The per-merge explanation isolates the change | In the same manual sample, comparing the PR's reported base to the merge included two CLI files from an intervening commit. The integrated commit's first-parent comparison contained the seven files from the transport change. [Reported-base comparison](https://github.com/NousResearch/hermes-agent/compare/b6b5acfc8e51c9da1537d7896d881eddf7022067...7ab5eebd0365b2cd69daa489f34a05847da65b2a) · [First-parent comparison](https://github.com/NousResearch/hermes-agent/compare/feddb86dbdaaa567d2e31457ea48884359ea4472...7ab5eebd0365b2cd69daa489f34a05847da65b2a) | Verify revision attribution across the merge methods proposed for V1, including a multi-commit rebase, two close merges, and recovery after missed events. A trustworthy overall branch comparison may leave attribution to one PR uncertain. |
| A comparison includes every commit in an integration | A local Git exercise isolated two changes using recorded branch revisions for a merge commit, squash, and rebase. After the rebase, the final commit and its parent exposed only the second change. [ADR-0009](docs/adr/adr-0009-merged-revision-attribution.md) | Verify actual GitHub delivery pairs and recovered associations, including out-of-order deliveries and one branch update containing multiple integrations. |
| Merge freshness survives failures | GitHub documents signed deliveries, delivery identifiers, and consumer recovery of failed deliveries. [Webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks) · [Failed webhook deliveries](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries) | Measure receipt and analysis duration separately. Check invalid signatures, early acknowledgement after durable acceptance, duplicate and delayed deliveries, and recovery after several merges during downtime. |
| Deployment stays attributable | The GitHub API exposes deployment status as a separate record. [Deployment statuses API](https://docs.github.com/en/rest/deployments/statuses) | Verify one environment with a supported revision match and one change with unavailable evidence. |
| Repository access stays within the pilot boundary | GitHub App installation credentials can be scoped to specific repositories and permissions. [GitHub App installation authentication](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation) · [ADR-0012](docs/adr/adr-0012-github-repository-access.md) | Check required evidence reads, both webhook event types, token renewal, and denied writes and out-of-scope private repository access. |
| Workspace setup respects role assignments | GitHub documents user authorization and repository access checks for a GitHub App installation. [GitHub App user authorization](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) · [ADR-0013](docs/adr/adr-0013-workspace-access.md) | Rehearse sign-in with eligible and ineligible users. Verify viewer and maintainer permissions, setup authorization, and access removal. |
| Public visitors can explore the published map | GitHub confirmed public repository visibility on November 27, 2026. REQ-005 defines the guest walkthrough. [ADR-0014](docs/adr/adr-0014-public-narys-demo.md) | Check public pages, direct requests, and cached responses against public and private evidence fixtures. Verify publication withdrawal and continued authorized workspace access. |
| The canvas supports merge comparison and evidence inspection | The disposable prototype establishes the interaction. React Flow documents viewport controls, accessible graph interactions, and custom nodes. [ADR-0015](docs/adr/adr-0015-v1-canvas-foundation.md) | Exercise stable map positioning, keyboard navigation, overlay focus return, and labeled uncertainty on a rendered retry example. |
| Managed extraction preserves source and publication boundaries | ADR-0022 approves the runtime. Integrated managed extraction remains pending. | Check scoped source disclosure, exact turn and artifact recovery, failed and duplicated work, and denial for unauthorized repositories. Evaluate source correspondence separately from successful artifact retrieval. |
| The workspace can build a useful starting map and explain changes | The prototype exercises merge inspection with synthetic evidence. The Flask reference supplies expected source relationships for automated setup. [Prototype observations](EXPERIENCE.md#8-prototypes-and-decisions) · [Flask reference](docs/research/2026-11-27-flask-merge-reference-case.md) | Exercise automated setup and merge updates against real repository evidence. Check the canvas with keyboard and assistive technology, including loading and recovery states. Compare engineer understanding with the team's normal GitHub handoff. |

### First operational slice

The existing slice uses selected-area setup and direct inference. Its published map, exact before and after revisions, decisive evidence, and rationale are the continuity baseline for the replacement. The managed slice must exercise whole-repository setup, source-backed expansion, and one landed change through the same pipeline. Verify capability selection on a comparison repository that uses a different supported stack. Large-repository benchmarking is deferred. [V1 specification](SPEC.md#3-observable-behavior) · [Design baseline approval](docs/approvals/v1-design-baseline.md) · [ADR-0023](docs/adr/adr-0023-repository-index-and-semantic-extraction.md)

Use Flask #4692 with its pinned source and PR record as the controlled verification case. Feed its recorded revision pair into the worker in a test environment and check the result through the workspace. Use the team-owned GitHub App on Narys for live delivery and rehearsal of the same processing path. Verify that the worker can keep the published map and evidence coherent when work is interrupted or PR attribution is uncertain. Keep the deployed workspace private until the public authorization, withdrawal, and unavailable states pass their integrated checks. [Flask reference](docs/research/2026-11-27-flask-merge-reference-case.md#4-findings-and-expected-canvas) · [GitHub App decision](docs/adr/adr-0012-github-repository-access.md) · [CONF-004, CONF-008, CONF-010, and CONF-014](SPEC.md#4-conformance-cases)

The previous first-slice approval binds the existing scope, specification, visual baseline, decisions, and engineering standards snapshot. Reconcile the affected scope and contracts before defining the managed extraction epic. Resolve the exact source check rules, storage types, read contracts, and verification cases in program design. [First-slice approval](docs/approvals/v1-first-slice-baseline.md) · [Applicable standards](#applicable-engineering-standards)

## 8. Decisions and evolution

| ADR | Decision | Status | Affected area |
|---|---|---|---|
| [ADR-0001](docs/adr/adr-0001-pilot-operating-model.md) | The pilot team self-hosts with Docker Compose. | Accepted | Deployment and operational ownership |
| [ADR-0002](docs/adr/adr-0002-repository-data-boundary.md) | Original model routing and repository data boundary decision. | Superseded by ADR-0021 | Model routing and source data boundary |
| [ADR-0003](docs/adr/adr-0003-model-gateway-deployment.md) | Original decision to bundle the gateway. | Superseded by ADR-0021 | Gateway packaging and onboarding |
| [ADR-0004](docs/adr/adr-0004-confirmed-map-ownership.md) | Keep the maintainer-confirmed map in the team's Narys installation. | Superseded | Replaced by ADR-0018 |
| [ADR-0005](docs/adr/adr-0005-merge-detection.md) | Trigger on a GitHub webhook and recover missed merges through API reconciliation. | Accepted | Update trigger, freshness, and recovery |
| [ADR-0006](docs/adr/adr-0006-merge-coverage.md) | Track architecture-changing merges from people and agents in the selected area. | Accepted | Merge coverage and scope |
| [ADR-0007](docs/adr/adr-0007-starting-map-scope.md) | Accept a file or folder selection or a plain-language description for the initial map. | Superseded by ADR-0023 | Setup, source retrieval, and area scope |
| [ADR-0008](docs/adr/adr-0008-map-update-evidence.md) | Check stated changes against merged source and surface possible divergence. | Accepted | Source correspondence, map updates, and uncertainty |
| [ADR-0009](docs/adr/adr-0009-merged-revision-attribution.md) | Accept pull request and branch-update events on the same webhook. | Accepted | Per-merge comparison and recovery |
| [ADR-0010](docs/adr/adr-0010-v1-application-runtime.md) | Use one TypeScript codebase with Next.js, React, and an analysis worker. | Accepted | Runtime, process boundaries, and packaging |
| [ADR-0011](docs/adr/adr-0011-v1-persistence.md) | Use one SQLite database on a local volume shared by the web and worker processes. | Accepted | Storage, transaction boundaries, and recovery |
| [ADR-0012](docs/adr/adr-0012-github-repository-access.md) | Use a team-owned GitHub App scoped to the pilot repository. | Accepted | Repository permissions, credentials, and webhook configuration |
| [ADR-0013](docs/adr/adr-0013-workspace-access.md) | Use Better Auth for GitHub sign-in and separately grant viewer or maintainer access. | Accepted | Workspace sign-in and permissions |
| [ADR-0014](docs/adr/adr-0014-public-narys-demo.md) | Launch with a live, read-only walkthrough of Narys. | Accepted | Public scope and release timing |
| [ADR-0015](docs/adr/adr-0015-v1-canvas-foundation.md) | Use React Flow for the V1 canvas, with shadcn/ui and Storybook for the React component foundation. | Accepted | Workspace rendering and interaction verification |
| [ADR-0016](docs/adr/adr-0016-pilot-gateway-product.md) | Original LiteLLM gateway selection. | Superseded by ADR-0021 | Model routing and gateway operation |
| [ADR-0017](docs/adr/adr-0017-workspace-publication.md) | Start workspaces private and allow opt-in public access for workspaces backed by public GitHub repositories. | Accepted | Workspace visibility, public authorization, and disclosure |
| [ADR-0018](docs/adr/adr-0018-automated-map-publication.md) | Generate the first map and publish later source-backed changes automatically. | Accepted | Map setup, publication, and revision-scoped evidence |
| [ADR-0019](docs/adr/adr-0019-revision-bound-evidence.md) | Publish claims with decisive revision-pinned source excerpts and read them in the selected context. | Accepted | Evidence retention and publication boundary |
| [ADR-0020](docs/adr/adr-0020-first-slice-source-checks.md) | Establish source support through a small set of AST checks for explicit code relationships. | Accepted | Source-check boundary for the first slice |
| [ADR-0021](docs/adr/adr-0021-direct-model-inference.md) | Use TanStack AI for direct model inference. | Superseded by ADR-0022 | Model routing and worker configuration |
| [ADR-0022](docs/adr/adr-0022-managed-codex-extraction.md) | Use the OpenAI TypeScript SDK with managed Codex as the sole extraction runtime. | Accepted | Extraction runtime, eligibility, and recovery |
| [ADR-0023](docs/adr/adr-0023-repository-index-and-semantic-extraction.md) | Index the pinned repository and compose validated ontology-guided fragments. | Accepted | Onboarding scope, semantic graph and incremental analysis |
| [ADR-0024](docs/adr/adr-0024-select-repository-and-tracked-branch.md) | Select the GitHub App repository and branch during setup and route managed work through the saved workspace target. | Accepted | Onboarding and repository authority |

The current V1 specification defines the existing observable contracts. Reconcile SPEC-001, SPEC-016/CONF-011, SPEC-020 and the linked area-based requirements and setup experience before starting the managed extraction implementation. Preserve the revision, authorization, reconciliation, and publication guarantees. [V1 specification](SPEC.md) · [First-slice approval](docs/approvals/v1-first-slice-baseline.md)
