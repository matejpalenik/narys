# Source-first semantic extraction

Narys publishes one immutable canonical SIR for an admitted repository revision. It combines source-backed findings from one managed investigation with deterministic software knowledge computed by the application.

The [architectural discovery audit](architectural-discovery.md) traces controlled findings through admission and projection. It also describes proposed changes for shared components, operation entries and repositories with multiple applications.

[Explore the architecture overview](architecture-overview.md) to run the existing SIR through the projection reader and Storybook on a pinned repository.

```mermaid
flowchart TD
  A[Acquire the pinned revision and complete inventory]
  A --> B[Compile structural knowledge locally]
  A --> C[Stage authorized source and investigation guidance]
  C --> D[Run the managed investigation]
  D --> E[Retrieve and validate the findings artifact]
  B --> F[Resolve source anchors and reconcile canonical facts]
  E --> F
  F --> G[Verify the candidate with the schema, source, and ontology]
  G --> H[Seal the snapshot and advance the eligible workspace head]
```

The worker verifies artifact origin and the exact submitted package before binding. The package restores these paths under `/workspace/investigation`.

```text
source/<authorized repository path>
inputs/run.json
inputs/repository-inventory.json
inputs/semantic-findings.schema.json
inputs/ontology-guidance/index.json
inputs/ontology-guidance/<module>/ontology.ttl
capabilities/skills/extract-semantic-model/SKILL.md
capabilities/skills/extract-semantic-model/references/runtime.md
capabilities/skills/extract-semantic-model/references/semantics.md
```

The package test checks the staged paths and file bytes. The local worker holds the structural SIR, canonical identities, provenance and assertion support. The Narys run staged 3,705,134 bytes before compression and uploaded one 833,031-byte archive. [Package construction](../../apps/worker/src/feature/architecture/infrastructure/analysis/semantic-investigation-package.ts) · [Transport comparison](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/EVALUATION.md#transport-comparison)

The worker retains a private source scope record keyed by content digest. It ties the exact pinned inventory and scope policy to the planned roots, included paths and blob digests, and excluded entries and reasons. The job saves the digest and counts when it records a submission intent and when it records the outcome. If access is revoked before a retry can prepare the source, the failed job keeps its existing scope record. Recovery checks the reconstructed package against the original submission fingerprint. Source scope records describe which files were available for the investigation. The sealed coverage records describe the analysis that the accepted evidence supports. [Job coordinator](../../apps/worker/src/feature/architecture/application/canonical-analysis-runner.ts)

At reconciliation, the worker stores a private coverage report and saves its digest with the job outcome. The report links the pin, inventory, source scope, candidate, and available findings artifacts. For each eligible path it records the established compiler module and exact checked citations, or the reason that phase has no recorded evidence. A checked citation covers the cited bytes. Each proposed workflow transition keeps its own disposition and original ordinal, including a withheld transition in a workflow whose definition bound. Pending work still uses its existing source scope and receipt. [Coverage construction](../../apps/worker/src/feature/architecture/application/investigation-coverage.ts)

TypeScript analysis establishes supported declarations, modules, invocations and control flow. Binding checks exact pinned source coordinates, resolves each reference to an existing canonical identity, and establishes the additional semantic records the checked evidence supports. Workflow steps refer to existing behavior. Synchronous progress cites a canonical witness. A static handoff additionally needs work correlation, consumer eligibility, and dispatch of the claimed work.

## What a proposed responsibility establishes

The [investigation guidance](../../.agents/skills/extract-semantic-model/references/semantics.md) asks for citations to each member or to the direct call that connects it to the group. The [worker](../../apps/worker/src/feature/semantic-model/domain/responsibility-membership.ts) resolves each member against the pinned source. A citation must fit inside the member's source range. A proposed callable can also be the unique target of a cited call in a proposed member. Another proposed caller needs its own checked direct call to that cited target. The worker checks reachability and dispatch before using a call. It does not extend support along an arbitrary chain.

Each ownership or participation link keeps its own evidence and remains inferred. Unsupported members are omitted and leave gaps. If none qualify, the worker withholds the component and its dependent capabilities. A verified excerpt establishes a source location. The business purpose of the code can still be misinterpreted.

Optional capability input and outcome citations in `narys-semantic-findings/v1` identify locations. The worker records an operation gap for each unconfirmed contract claim and distinguishes unavailable or invalid source. It preserves any independently checked implementation. A location alone cannot establish an operation input, outcome or committed effect.

## Other source checks

For configured project roots, the compiler resolves an explicit `workspace:*` dependency when its package name is unique in the selected source and the compiler mode enforces the pinned package exports. The PostgreSQL work handoff recognizes a parameterized queue write and a single row-locking lease claim for the same composite key. Its proof checks the successful transaction path, the compiler-resolved database adapters, and dispatch of the complete claimed row after an absence check.

Specialist coverage is scoped to the operation, receiver assessment, or handoff actually checked. A route module or receiver with an unresolved claim carries a source-backed gap. A rejected durable handoff is reported at revision scope, with the same gap in semantic and durable-work coverage. The inspector reads these assessments from the sealed SIR.

The worker uses the canonical draft.4 schema, graph checks, pinned source verification, and Jena admission. Previously sealed draft.3 snapshots use their original read contract. The first map requires a complete pinned inventory, an admitted architectural finding, and an outcome for each planned scope. The worker preserves the previous head when a candidate fails that gate. Eligible comparisons can retain admitted structural snapshots with explicit limitations. After onboarding, the map advances through a continuous chain of checked branch intervals. A comparison can be available at its own exact revisions while an earlier interval remains pending. [Contiguous advancement](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-003-contiguous-map-advancement.md)

PostgreSQL records sanitized outcomes separately from hosted receipts. The raw artifact is available under its digest in protected extraction storage. When importing a canonical SQLite backup with queued earlier-format submissions, reconcile them with the last SQLite worker before cutover. The importer keeps terminal receipts and unsent jobs. [Database cutover](../how-to/postgresql.md#import-an-existing-canonical-sqlite-database)

The application coordinator owns the run lifecycle. `ExtractionRun` records valid phases and artifact references. `SourceAnchorResolver` and `WorkflowEvidencePolicy` check referents and qualified claims. `SemanticBindingService` contributes them to `SirDraft` through the canonical reconciliation policy. `SirSnapshot` owns the admitted graph. The PostgreSQL job and snapshot stores enforce lease and generation fencing. `SirWorkspaceReads` serves protected projection and inspector requests against a sealed revision. [Coordinator](../../apps/worker/src/feature/architecture/application/canonical-analysis-runner.ts) · [Binding](../../apps/worker/src/feature/semantic-model/application/semantic-binding.ts) · [Publication](../../apps/worker/src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs.ts)

The cutover removed `sir-semantic-naming.ts`, `sir-semantic-boundaries.ts`, `fact-proposals.ts`, and the repository-enumerated proposal, ontology-selection, and advisory-coverage schemas. The managed semantic session and the source-anchored findings contract replace the old hosted adapter and grant-based transport. [Active session adapter](../../apps/worker/src/feature/semantic-model/infrastructure/inference/managed-semantic-session.ts) · [Findings contract](../../apps/worker/src/feature/semantic-model/contract/semantic-findings-contract.ts)

The approved [specification](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/SPEC.md) and [implementation plan](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/PLAN.md) define the release requirements. The [progress record](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/PROGRESS.md) tracks verified results.
