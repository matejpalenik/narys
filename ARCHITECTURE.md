# Narys architecture

## 1. Overview

The web application currently shows the [session shell](packages/ui/src/components/workspace-shell.tsx) with GitHub sign-in and sign-out. The workspace and canvas below describe the approved target. The backend uses one canonical SIR snapshot per admitted repository revision and one managed Codex session per revision. PostgreSQL keeps verified GitHub branch intervals and the last admitted workspace snapshot. The source-first specification defines the active extraction boundary. Its progress and evaluation records describe the verified behavior and open acceptance checks. [Source-first extraction](docs/extraction/README.md) · [Implementation progress](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/PROGRESS.md) · [Managed extraction](docs/adr/adr-0022-managed-codex-extraction.md)

The product owner approved the [Projection Engine target](#projection-engine-target) on December 7, 2026 as the basis for specification review. [Architecture approval and frozen review revision](docs/approvals/projection-engine-architecture.md)

Specification handoff approval: The product owner approved the original architecture draft as the basis for the V1 specification on November 27, 2026. The reviewed snapshot has SHA-256 `34d1bf2b2481f64b1bf33c80bd20b5d707c79ac2e7a62ca78fbde3fef7f890c9`. ADR-0017 and ADR-0018 record later approved directions. [Original reviewed snapshot](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/approvals/architecture-34d1bf2b2481.snapshot) · [Approved V1 specification](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md)

Narys builds a starting architecture map for an authorized GitHub repository and automatically publishes supported changes after merges. Engineers can inspect the code that supports each claim, available rationale, and separately sourced deployment evidence. The repository can be public or private. Each workspace scopes access and maps to its own repository and tracked branch. [Automated map requirement](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/requirements/v1-automated-map.md) · [Repository scope decision](docs/adr/adr-0023-repository-index-and-semantic-extraction.md)

## 2. Architecture drivers

| Source | Driver | Design implication |
|---|---|---|
| REQ-001, UX-001, UX-005, [ADR-0023](docs/adr/adr-0023-repository-index-and-semantic-extraction.md) | Architecture-changing merges in the tracked repository trigger an update. | Evaluate changes at identifiable revisions independently of authorship. Surface incomplete evidence and keep processing while the workspace is closed. |
| REQ-002 | Engineers inspect the recorded reason or recognize its absence. | Retain a reference to the rationale record with each displayed explanation. Keep the reason attributable independently of the code observation. |
| REQ-003 | Deployment can be established separately from merge. | Associate deployment evidence with the observed environment and revision. Keep merge processing independent of deployment evidence. |
| REQ-004, UX-008, [ADR-0023](docs/adr/adr-0023-repository-index-and-semantic-extraction.md) | A maintainer connects a repository and Narys generates its source-backed map. | Inventory the repository at a pinned revision and analyze supported scopes. Keep the revision and evidence available on the canvas. |
| REQ-005, [public demo release](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/requirements/v1-public-narys-demo.md) | A visitor can follow the real Narys map and merged changes without signing in. | Keep the public view limited to intentionally published records and preserve signed-in maintenance. |
| UX-003 | The full-screen canvas remains the project surface while engineers inspect recent merges and PR details. | Keep the selected revision, change, and map in one browser workspace. Read the same underlying records in the canvas and its overlays. |

### Applicable engineering standards

Use the adopted general, frontend, and TypeScript engineering standards recorded in AGENTS.md. Use one domain boundary for the living architecture. Keep it independent of the UI and GitHub, PostgreSQL, and model adapters. Separate setup and ingestion commands from workspace reads. Both use the same store. [Standards adoption](AGENTS.md#engineering-standards)

Use pnpm workspaces and Turborepo, with the Next.js application under `apps/narys/`. The production app uses the root pnpm lockfile and Node.js version. Use the same build and check commands locally and in GitHub Actions. Use Vitest for unit and integration tests, including real PostgreSQL transactions. Use Playwright Test for the integrated browser journey and Storybook for component verification. Apply the adopted TypeScript, lint, build, and dependency checks. [Starter commands](README.md#run-the-application-starter) · [Canvas foundation](docs/adr/adr-0015-v1-canvas-foundation.md)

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
title: C4 L2 · Source-first extraction
---
flowchart LR
    browser["Project workspace<br/>Web application · canvas and inspection controls · React"]
    github["GitHub<br/>External software system · source and evidence"]
    hosted["OpenAI-hosted Codex<br/>External service · pinned source investigation"]
    subgraph team["Local Narys environment"]
        service["Narys web process<br/>Server application · workspace requests and webhook intake · Next.js"]
        worker["Analysis worker<br/>Background process · Node.js · indexing and semantic analysis"]
        store[("Narys store<br/>Data store · map, evidence and analysis progress")]
        service -->|"Reads map and records work · persistence adapter"| store
        worker -->|"Claims work and commits verified revisions · persistence adapter"| store
    end
    worker -->|"Stages source and retrieves findings · OpenAI TypeScript SDK"| hosted
    browser -->|"Reads workspace and submits setup choices · HTTPS"| service
    worker -->|"Reads revision evidence and recovers missed merges · GitHub API over HTTPS"| github
    github -->|"Delivers pull request and branch-update events · same HTTPS endpoint"| service
```

| Container | Responsibility | Owns or uses |
|---|---|---|
| Project workspace | Present the map, recent merges, and evidence. Keep the selected revision and overlay state during inspection. | React Flow renders the graph. Use shadcn/ui with Storybook for controls, TanStack Query for protected reads and progress polling, and nuqs for restorable URL state. The workspace owns transient interaction state. [ADR-0015](docs/adr/adr-0015-v1-canvas-foundation.md) |
| Narys web process | Serve the workspace, apply authorized configuration, and record webhook work. | Next.js process. Uses the application rules and server-side access checks. [ADR-0010](docs/adr/adr-0010-v1-application-runtime.md) |
| Analysis worker | Compile pinned TypeScript locally, run source investigation, and publish verified graph revisions. | Node.js process using the TypeScript compiler and the OpenAI TypeScript SDK. Narys owns durable work and the managed session, turn, and artifact references. [Worker composition](apps/worker/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts) · [Source-first extraction](docs/extraction/README.md) |
| Narys store | Preserve enough project and processing state for revision comparisons, restarts, and recovery. | Canonical home for the automatically built map, with revision and evidence references. PostgreSQL 19 with pgvector shared by the web and worker processes. [ADR-0025](docs/adr/adr-0025-postgresql-persistence.md) · [ADR-0018](docs/adr/adr-0018-automated-map-publication.md) |

## 5. Domain and data architecture

Use the connected repository and tracked branch to scope the workspace. Record the initial map with its source revision and keep later revisions available for comparison. An architecture observation concerns a component, responsibility, or relationship at an identifiable revision. Source, rationale, and deployment evidence have separate origins.

### Repository indexing and semantic extraction

1. **Acquire the pinned repository.** Inventory the complete tracked tree. Apply the pinned repository policy to the investigation and preserve the complete inventory for Files.
2. **Produce structural knowledge and semantic findings.** The TypeScript compiler establishes source identities and supported computational relationships locally. A managed session investigates the authorized source with the findings schema and ontology guidance.
3. **Bind, admit and seal.** The worker verifies source anchors and workflow witnesses, reconciles findings with the structural knowledge, and admits the immutable snapshot through the canonical schema and ontology checks. The canvas and inspector use the same canonical identities for overview, expansion and evidence. [Source-first specification](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/SPEC.md) · [Protected projection examples](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/PROJECTIONS.md)

The Narys app authorizes workspace reads and passes admitted snapshots to `packages/projection`. The package produces validated scenes and inspector responses from the canonical SIR. The [Storybook fixtures](apps/storybook/fixtures) verify the projection contracts while the new canvas is under development. [Projection package](packages/projection/README.md)

Revision comparisons use the exact before and after snapshots for the verified GitHub interval. The checked branch sequence governs map advancement. A later comparison can be available while the map stays at the last supported revision. [Contiguous advancement](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-003-contiguous-map-advancement.md)

### Projection Engine target

The protected source-module pilot runs bounded reads over an exact authorized seal through the existing projection engine. Compatible routes use complete SIR snapshots. The web application owns workspace access, snapshot resolution, source evidence retrieval, and composition. Canonical admission, sealing and head advancement use the existing SIR and publication boundaries. [Current-state assessment](docs/research/2026-12-07-projection-engine-baseline.md) · [ADR-0026](docs/adr/adr-0026-bounded-semantic-reader.md) · [Pilot operation](docs/how-to/postgresql.md#enable-the-protected-structure-pilot)

The projection engine resolves applicable context and applies versioned witness rules. It owns membership, placement, navigation, omission accounting, and preservation of exact executable flow. The workspace renders typed results and holds transient interaction state. The matcher's comparison result identifies two exact, authorized snapshots. A same-commit correction records a separate analysis generation and follows the existing publication gates. Intended architecture, agent activity, and assurance remain independently sourced inputs to future workspace composition. [Context](docs/adr/adr-0027-projection-context-eligibility.md) · [Witnesses and aggregation](docs/adr/adr-0028-witnessed-projection-relations.md) · [Comparison](docs/adr/adr-0029-immutable-revision-comparison.md) · [Composition](docs/adr/adr-0030-compose-workspace-state-outside-projection.md)

Start with a protected structural scope, member continuation and inspector witness. Keep the existing read path available for compatibility until scoped integrity and equivalence pass and cutover is approved. Verify seal integrity and applicable origin access before a successful read. The [approved review bundle](docs/approvals/projection-engine-architecture.md) records the detailed design, migration assumptions, and worked examples.

### Evidence publication boundary

The web process resolves the selected observation within the authorized workspace and its pinned map revision or comparison side. The inspector returns the decisive excerpt and its source location. [ADR-0019](docs/adr/adr-0019-revision-bound-evidence.md)

Validate the versioned findings artifact, exact pinned spans and supported claims before admission. Canonical verification checks record authority and reference integrity. Workflow handoffs require a verified write, claim, correlation and dispatch. The snapshot records unresolved claims and incomplete coverage as gaps. [Findings contract](apps/worker/src/feature/semantic-model/contract/semantic-findings-contract.ts) · [ADR-0020](docs/adr/adr-0020-first-slice-source-checks.md)

### Material interfaces

| Boundary | Provider or owner | Consumer | Contract and compatibility |
|---|---|---|---|
| Repository and delivery records | GitHub | Narys application | GitHub's pull request, repository, and deployment contracts. Use GitHub App installation permissions scoped to the connected repository. Check the needed fields and revisions with fixtures. [Pull request API](https://docs.github.com/en/rest/pulls/pulls) · [Deployment statuses API](https://docs.github.com/en/rest/deployments/statuses) · [ADR-0012](docs/adr/adr-0012-github-repository-access.md) |
| Merge signal | GitHub | Narys webhook endpoint | Signed GitHub pull request events. Validate the signature and filter the repository, tracked branch, action, and merged status before accepting work. [Webhook events](https://docs.github.com/en/webhooks/webhook-events-and-payloads#pull_request) · [ADR-0005](docs/adr/adr-0005-merge-detection.md) |
| Branch revision evidence | GitHub | Narys webhook endpoint and reconciliation | Signed target-branch `push` events on the same endpoint as pull request events. Use GitHub commit records to validate the scope and attribution of the transition. [GitHub push event](https://docs.github.com/en/webhooks/webhook-events-and-payloads#push) · [ADR-0009](docs/adr/adr-0009-merged-revision-attribution.md) |
| Workspace reads and setup | Narys application | Project workspace | Better Auth handles GitHub sign-in and sessions. Narys owns server-side role checks for workspace reads and setup. [ADR-0013](docs/adr/adr-0013-workspace-access.md) · [ADR-0018](docs/adr/adr-0018-automated-map-publication.md) |
| Published workspace reads | Narys application | Anonymous visitors | Read-only responses for a deliberately published eligible workspace. Apply eligibility and field selection on the server before serving map or evidence data. [ADR-0017](docs/adr/adr-0017-workspace-publication.md) |
| Revision-bound evidence reads | Living architecture queries in the web process | Canvas and inspector | Resolve the workspace, selected map revision or comparison, and observation together. Apply workspace access and evidence eligibility before returning the referenced evidence. [ADR-0019](docs/adr/adr-0019-revision-bound-evidence.md) |
| Scoped semantic reads (target) | PostgreSQL and validated fixture adapters | Projection Engine and inspector | Resolve and authorize one exact seal. Fetch ordered canonical support within the applicable bounds. [ADR-0026](docs/adr/adr-0026-bounded-semantic-reader.md) |
| Semantic scenes and comparison (target) | Projection Engine and revision comparison | Canvas, inspector, and workspace composition | Keep schema syntax with the generated contracts. Preserve rules, policy pins, exact snapshot references, and supported disclosure. [Projection contract](packages/projection/contract/README.md) · [Projection specification](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#10-scoped-semantic-projection-amendment) |
| Managed extraction | OpenAI Agents API | Narys worker | Stage the authorized source package and retrieve the findings artifact from its turn. Persist the submission identity and receipt before binding and admission. [ADR-0022](docs/adr/adr-0022-managed-codex-extraction.md) · [Extraction skill](.agents/skills/extract-semantic-model/SKILL.md) |

## 6. Runtime, deployment, and recovery

Run the Narys web and worker processes locally during development. Keep the OpenAI API credential in worker configuration and outside the hosted task environment. Recover asynchronous sessions from durable work records. Check the exact turn and artifact before admitting a result. Fence stale attempts and commit verified graph publication with its work state. [ADR-0022](docs/adr/adr-0022-managed-codex-extraction.md)

The source-first worker returns a temporarily unavailable pinned source job to its existing queue. It preserves the revision and any recorded hosted receipt. The approved failure-inspection and maintainer-retry requirements govern the corresponding workspace experience. [Pinned source recovery](apps/narys/tests/integration/sir-worker-cutover.test.ts) · [Failure inspection and retry](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#6-managed-extraction-amendment)

Signed GitHub App merge and tracked-branch webhooks are the primary triggers. The application stores accepted deliveries before acknowledging them. Periodic GitHub history reconciliation recovers missed work using the same records, including local runs without reachable webhook ingress. The worker schedules the pinned branch revision and comparison endpoints. [ADR-0005](docs/adr/adr-0005-merge-detection.md) · [ADR-0012](docs/adr/adr-0012-github-repository-access.md) · [Job scheduling](apps/worker/src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs.ts)

Use Better Auth with Next.js for GitHub sign-in and its Drizzle adapter for PostgreSQL-backed browser sessions. The application verifies repository eligibility at sign-in and enforces operator-assigned viewer or maintainer access on protected requests. Browser sessions and user authorization stay separate from installation credentials and signed webhook delivery. [ADR-0013](docs/adr/adr-0013-workspace-access.md)

Workspace publication is a standard V1 setting. Every workspace starts private. The operator can enable public reads when the connected repository is public. The same page and workspace data authorization rules apply for the Narys demo and other eligible workspaces. Admit only public evidence to guest responses. The conformance cases cover the default, explicit publication, and withdrawal. [ADR-0017](docs/adr/adr-0017-workspace-publication.md) · [V1 specification](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#4-conformance-cases)

The later website presents Narys's live architecture as a deliberately published read-only artifact. Sign-in and the existing workspace permission checks protect write actions. Verify map, comparison, and evidence eligibility before enabling guest reads. [Public walkthrough requirement](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/requirements/v1-public-narys-demo.md) · [ADR-0013](docs/adr/adr-0013-workspace-access.md) · [ADR-0017](docs/adr/adr-0017-workspace-publication.md)

For a per-merge explanation, identify the target branch revisions immediately before and after the integration. Record signed target-branch updates and pull request events on the same webhook endpoint. Correlate with GitHub PR and commit evidence before attributing a comparison to one PR. When a verified branch comparison supports a map change and the individual PR remains uncertain, report the supported change with its revision evidence and mark the attribution unconfirmed. [Commit comparison API](https://docs.github.com/en/rest/commits/commits#compare-two-commits) · [ADR-0009](docs/adr/adr-0009-merged-revision-attribution.md)

Build the Next.js web app and Node.js worker as separate images from the same release revision. The worker reads durable pending work and keeps analysis outside the webhook request. Both use repository contracts and persistence from `@narys/shared` and the canonical model from `@narys/semantic-model`. Run specialized Python tooling in a separate container if a demonstrated need arises. [ADR-0010](docs/adr/adr-0010-v1-application-runtime.md) · [Worker setup](apps/worker/README.md)

Use one PostgreSQL 19 database with pgvector. Drizzle ORM and the Node.js `pg` driver provide asynchronous persistence. The operator applies the version-controlled migrations before web and worker startup. The two processes share the database and an artifact directory for pinned inventory and extraction evidence. On Neon, run migrations on the direct connection and use a bounded pool for application traffic. Self-hosted deployments use the same schema and client. [PostgreSQL migrations](packages/shared/src/feature/architecture/infrastructure/migrations/postgresql/) · [ADR-0025](docs/adr/adr-0025-postgresql-persistence.md) · [Operations guide](docs/how-to/postgresql.md)

Serialize workspace setup, delivery receipt, scan updates, and publication at the workspace boundary. Record a delivery before acknowledging it. Commit the sealed model, any eligible head change, and job completion together. Restore PostgreSQL state with its artifact backup. Reconcile later merges through GitHub after recovery.

## 7. Verification and open design work

| Concern | Evidence now | Next verification |
|---|---|---|
| The pilot team can operate and recover the service | Docker documents single-host Compose deployment and persistence across container replacement using volumes. [Compose deployment](https://docs.docker.com/compose/how-tos/production/) · [Volume lifecycle](https://docs.docker.com/engine/storage/volumes/#a-volumes-lifecycle) | Exercise startup, upgrade, and restore on the pilot host. Verify the workspace resumes from its persisted state and catches up with merges that arrived during downtime. |
| Background work can survive an interrupted publication | PostgreSQL integration tests exercise retained jobs, replacement leases, and rollback before job completion. [Publication tests](apps/narys/tests/integration/sir-postgres-publication.test.ts) | Rehearse web and worker process restarts in Compose. Verify work recovery, consistent publication, and receipt of new webhooks during analysis. |
| The web and worker processes can share a recoverable store | The PostgreSQL integration suite uses independent pools for concurrent workspace setup, revision claims, and duplicate delivery receipt. [Concurrency test](apps/narys/tests/integration/postgres-concurrency.test.ts) | Restore the database and artifact backups together in the intended environment. Check reconciliation. |
| A starting map and merge update have a reference answer | Inspection of Flask PR #4692 established the prior JSON response flow, the provider relationship, and the PR rationale. A syntax-tree check corroborated the real delegation claim and found a mismatch with a synthetic wrong-default claim. [Flask reference case](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/research/2026-11-27-flask-merge-reference-case.md) | Check that Narys finds the provider wiring across directories, shows the mismatch against source, attributes the rationale, and identifies the missing deployment observation. |
| Revision and rationale can be checked independently | A manual sample of Hermes Agent PR #13347 found the shared `NormalizedResponse` type in merge commit `7ab5eebd0365b2cd69daa489f34a05847da65b2a`. The PR records the reason for introducing the shared response shape before generalizing the adapter. [PR #13347](https://github.com/NousResearch/hermes-agent/pull/13347) · [Source at the merged revision](https://github.com/NousResearch/hermes-agent/blob/7ab5eebd0365b2cd69daa489f34a05847da65b2a/agent/transports/types.py#L49-L60) | Exercise architecture derivation on a real area and a short sequence of qualifying changes. Compare claims with a maintainer's reading of the evidence. Measure correction effort, processing time, and gaps. |
| The per-merge explanation isolates the change | In the same manual sample, comparing the PR's reported base to the merge included two CLI files from an intervening commit. The integrated commit's first-parent comparison contained the seven files from the transport change. [Reported-base comparison](https://github.com/NousResearch/hermes-agent/compare/b6b5acfc8e51c9da1537d7896d881eddf7022067...7ab5eebd0365b2cd69daa489f34a05847da65b2a) · [First-parent comparison](https://github.com/NousResearch/hermes-agent/compare/feddb86dbdaaa567d2e31457ea48884359ea4472...7ab5eebd0365b2cd69daa489f34a05847da65b2a) | Verify revision attribution across the merge methods proposed for V1, including a multi-commit rebase, two close merges, and recovery after missed events. A trustworthy overall branch comparison may leave attribution to one PR uncertain. |
| A comparison includes every commit in an integration | A local Git exercise isolated two changes using recorded branch revisions for a merge commit, squash, and rebase. After the rebase, the final commit and its parent exposed only the second change. [ADR-0009](docs/adr/adr-0009-merged-revision-attribution.md) | Verify actual GitHub delivery pairs and recovered associations, including out-of-order deliveries and one branch update containing multiple integrations. |
| Merge freshness survives failures | GitHub documents signed deliveries, delivery identifiers, and consumer recovery of failed deliveries. [Webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks) · [Failed webhook deliveries](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries) | Measure receipt and analysis duration separately. Check invalid signatures, early acknowledgement after durable acceptance, duplicate and delayed deliveries, and recovery after several merges during downtime. |
| Deployment stays attributable | The GitHub API exposes deployment status as a separate record. [Deployment statuses API](https://docs.github.com/en/rest/deployments/statuses) | Verify one environment with a supported revision match and one change with unavailable evidence. |
| Repository access stays within the pilot boundary | GitHub App installation credentials can be scoped to specific repositories and permissions. [GitHub App installation authentication](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation) · [ADR-0012](docs/adr/adr-0012-github-repository-access.md) | Check required evidence reads, both webhook event types, token renewal, and denied writes and out-of-scope private repository access. |
| Workspace setup respects role assignments | GitHub documents user authorization and repository access checks for a GitHub App installation. [GitHub App user authorization](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) · [ADR-0013](docs/adr/adr-0013-workspace-access.md) | Rehearse sign-in with eligible and ineligible users. Verify viewer and maintainer permissions, setup authorization, and access removal. |
| Public visitors can explore the published map | GitHub confirmed public repository visibility on November 27, 2026. REQ-005 defines the guest walkthrough. [ADR-0014](docs/adr/adr-0014-public-narys-demo.md) | Check public pages, direct requests, and cached responses against public and private evidence fixtures. Verify publication withdrawal and continued authorized workspace access. |
| The canvas supports merge comparison and evidence inspection | The disposable prototype establishes the interaction. React Flow documents viewport controls, accessible graph interactions, and custom nodes. [ADR-0015](docs/adr/adr-0015-v1-canvas-foundation.md) | Exercise stable map positioning, keyboard navigation, overlay focus return, and labeled uncertainty on a rendered retry example. |
| Managed extraction preserves source and publication boundaries | The pinned Narys run used a source-only managed package, retained its findings, and published an admitted snapshot with inspectable workflows. PostgreSQL tests exercise recovery, lease fencing and contiguous map advancement. [Evaluation](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/EVALUATION.md) · [Continuity verification](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-003-contiguous-map-advancement.md) | Verify the independently expected path from verification to the analyzed repository's publication decision. |
| The workspace can build a useful starting map and explain changes | The prototype exercises merge inspection with synthetic evidence. The Flask reference supplies expected source relationships for automated setup. [Prototype observations](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/EXPERIENCE.md#8-prototypes-and-decisions) · [Flask reference](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/research/2026-11-27-flask-merge-reference-case.md) | Exercise automated setup and merge updates against real repository evidence. Check the canvas with keyboard and assistive technology, including loading and recovery states. Compare engineer understanding with the team's normal GitHub handoff. |

### First operational slice

The earlier selected-area implementation established the continuity baseline for the map and its evidence. The source-first implementation exercises whole-repository setup and source-backed expansion. A landed change through the integrated workflow and independent capability discovery on a different supported repository remain separate acceptance checks. [V1 specification](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#3-observable-behavior) · [Design baseline approval](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/approvals/v1-design-baseline.md) · [Source-first evaluation](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/EVALUATION.md)

Use Flask #4692 with its pinned source and PR record as the controlled verification case. Feed its recorded revision pair into the worker in a test environment and check the result through the workspace. Use the team-owned GitHub App on Narys for live delivery and rehearsal of the same processing path. Verify that the worker can keep the published map and evidence coherent when work is interrupted or PR attribution is uncertain. Keep the deployed workspace private until the public authorization, withdrawal, and unavailable states pass their integrated checks. [Flask reference](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/research/2026-11-27-flask-merge-reference-case.md#4-findings-and-expected-canvas) · [GitHub App decision](docs/adr/adr-0012-github-repository-access.md) · [CONF-004, CONF-008, CONF-010, and CONF-014](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#4-conformance-cases)

The first-slice approval binds the existing scope, specification, visual baseline, decisions, and engineering standards snapshot. The source-first plan records the approved replacement and its verification milestones. [First-slice approval](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/approvals/v1-first-slice-baseline.md) · [Source-first implementation plan](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/PLAN.md)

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
| [ADR-0011](docs/adr/adr-0011-v1-persistence.md) | Original SQLite persistence decision. | Superseded by ADR-0025 | Storage, transaction boundaries, and recovery |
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
| [ADR-0025](docs/adr/adr-0025-postgresql-persistence.md) | Use PostgreSQL 19 and pgvector as the application data store. | Accepted | Persistence, auth storage, and recovery |
| [ADR-0026](docs/adr/adr-0026-bounded-semantic-reader.md) | Serve projection through a bounded semantic reader for an exact verified seal. | Accepted | Scoped reads, fixture equivalence, and integrity |
| [ADR-0027](docs/adr/adr-0027-projection-context-eligibility.md) | Resolve context at the applicable semantic support. | Accepted | Contextual eligibility and isolation |
| [ADR-0028](docs/adr/adr-0028-witnessed-projection-relations.md) | Derive and aggregate relationships with versioned witness rules. | Accepted | Evidence-backed relationships, aggregates, and inspection |
| [ADR-0029](docs/adr/adr-0029-immutable-revision-comparison.md) | Compare exact immutable snapshot pairs. | Accepted | Cross-revision identity, correction, and evidence retention |
| [ADR-0030](docs/adr/adr-0030-compose-workspace-state-outside-projection.md) | Compose future control views in the application. | Accepted | Observed, intended, reported, and verified state |

The archived V1 specification records the approved observable contracts for the first slice. The managed extraction handoff covered SPEC-001, SPEC-016/CONF-011, SPEC-020 and the linked area-based requirements and setup experience. Preserve the revision, authorization, reconciliation, and publication guarantees. [Archived V1 specification](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md) · [First-slice approval](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/approvals/v1-first-slice-baseline.md)
