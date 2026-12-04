# Program design for managed repository extraction

The [approved repository-wide mapping design](managed-extraction-issue-12-repository-mapping-redesign.md) governs #12 batching, evidence ranges, reusable selection, and attempt recovery. Use the [approved issue amendment](../approvals/managed-extraction-issue-12-ticket-cd3450be4d5d.snapshot) for the corresponding first-map acceptance checks.

This draft implements the [approved cutover epic](../approvals/managed-extraction-epic.md), the [reviewed SPEC and UX amendments](../approvals/managed-extraction-planning.md), and ADR-0022 and ADR-0023. Apply the [adopted TypeScript and engineering profiles](../../AGENTS.md#engineering-standards). The working profile manifest matches `2e02e07dae2a17600eb8fa6c934b905d23a16e95429a6ae876b09f2a0e6f0e29`. Reuse the web and worker processes, SQLite, signed GitHub intake, and existing access and comparison rules. The production hard cut connects both onboarding and integration analysis to the same managed extraction path.

The first-party index acceptance amendment is proposed for review. The [approved program snapshot](../approvals/managed-extraction-program-design-b3e578e0b546.snapshot) retains the prior gate.

## Files

Paths in the table are relative to the indicated directory. A directory abbreviation is stated in full at its first use. All new locations below are proposed.

| Directory | Expected files | Responsibility |
|---|---|---|
| `apps/narys/src/app/api/workspaces/[workspaceId]/` | Change `setup/route.ts`, `view/route.ts`. Add `retry/route.ts`. | Decode the branch, paged reads, and narrow retry request. Reuse trusted-origin, bounded-body, and private response handling. |
| `apps/narys/src/app/api/github/`, `apps/narys/src/feature/architecture/api/` | Change `webhook/route.ts` and `github-webhook.ts`, respectively. | Filter signed deliveries against the persisted tracked branch and existing installation and repository checks. |
| `apps/narys/src/feature/architecture/application/` | Change `workspace-commands.ts`, `workspace-queries.ts`, `workspace-ports.ts`, `repository-reader.ts`, `analysis-worker.ts`, `merge-analysis-worker.ts`, and `merge-ports.ts`. Add `repository-analysis.ts`, `extraction-ports.ts`, and `extraction-admission.ts`. | Use existing commands and queries for access. Coordinate durable index, selection, and extraction stages with shared claim admission. Keep integration discovery, attribution, and continuity in the merge path. |
| `apps/narys/src/feature/architecture/domain/` and feature root | Change `architecture-workspace.ts`, `identity.ts`, `observations.ts`, `integration.ts`, and `view-contract.ts`. Add `domain/repository-analysis.ts`. | Model repository, branch, revision and publication identity, scope outcomes, and graph candidates versus admitted facts. Define approved read and retry contracts. |
| Feature `infrastructure/github/`, `infrastructure/analysis/`, `infrastructure/inference/` | Change `github-api.ts`, `github-integration-history.ts`, `ast-checker.ts`, `integration-source-checker.ts`, and `checked-source-map.ts` where they consume the legacy candidate or map shapes. Add `pinned-git-source.ts`, `scip-repository-index.ts`, `local-extraction-artifacts.ts`, and `ontology-evidence-checker.ts` under `analysis/`. Add `managed-codex-adapter.ts` under `inference/`. | Read immutable Git objects, index supported projects, persist scoped artifact bytes, independently prove claims, and adapt managed sessions. Reuse existing syntax and continuity checks where their proof applies. |
| Feature persistence and runtime | Change `infrastructure/adapters/sqlite/schema-sqlite.ts`, `analysis-read-adapter-sqlite.ts`, `read-adapter-sqlite.ts` in that directory, `infrastructure/stores/job-store-sqlite.ts`, `merge-store-sqlite.ts`, `merge-listings-sqlite.ts`, `infrastructure/repositories/workspace-repository-sqlite.ts`, `infrastructure/mappers/workspace-persistence-mapper-sqlite.ts`, both existing SQLite publication writers, and both files in `infrastructure/runtime/`. Add `infrastructure/stores/extraction-store-sqlite.ts`. Generate the next migration and its journal and snapshot under `infrastructure/migrations/sqlite/`. | Persist attempts, coverage, immutable graph generations and revision pointers. Publish by guarded transactions. Compose worker and web services with separate credentials. |
| Feature `ui/` and Storybook | Change `workspace.tsx`, `workspace-surface.tsx`, `workspace-view-client.ts`, `canvas.tsx`, `evidence-panel.tsx`, and `workspace.css`. Add `code-map.tsx`, `analysis-coverage.tsx`, and `docs/design/prototypes/canvas-storybook/src/ManagedRepositoryWorkspace.stories.tsx`. Update existing shared application stories if their props change. | Implement setup, Files and Components navigation, coverage and retry through app-owned components. Keep view selection local. Render the new states using existing shadcn primitives and the approved canvas and inspector patterns. |
| Build and configuration | Change `apps/narys/package.json`, `pnpm-lock.yaml`, `Dockerfile`, `compose.yaml`, `apps/narys/.env.example`, `apps/narys/src/config/environment.ts`, `worker-environment.ts`, and `README.md`. Add `apps/narys/scripts/package-extraction-bundle.mts`. | Pin the SDK and indexer tooling, stage the trusted ontology and skill bundle, and document the local setup. Keep server reads and browser TanStack Query. |
| Cutover removals | Remove `application/candidate-contract.ts`, `application/integration-candidate-contract.ts`, and `infrastructure/inference/tanstack-ai-adapter.ts` under the feature once callers use the revised contracts. Replace `apps/narys/tests/unit/model-route.test.ts` with the managed contract tests below. | Remove obsolete prompt, inference and provider-selection paths. Preserve evidence and scope validation above the provider boundary. |
| Tests | Add `apps/narys/tests/unit/managed-codex-adapter.test.ts`, `tests/integration/repository-inventory.test.ts`, `tests/integration/extraction-admission.test.ts`, `tests/integration/managed-extraction-publication.test.ts`, and `tests/browser/managed-repository.spec.ts` under `apps/narys/`. Adapt existing `starting-map.test.ts`, `merge-upgrade.test.ts`, `merge-publication.test.ts`, `github-delivery.test.ts`, `github-integration-history.test.ts`, `migrations.test.ts`, `workspace-properties.test.ts`, `merge-continuity-model.test.ts`, `environment.test.ts`, `workspace.spec.ts`, and their affected fixtures. | Exercise normal boundaries and preserve the existing regression assertions for attribution, authorization, exact evidence, and continuity. |

## Types and signatures

Name the source provider's descriptor `SourceCodeRepositoryDescriptor` in `application/repository-reader.ts` and update its consumers. Preserve its fields and semantics. Reuse `AccessGrant`, `AcceptedIntegration`, and `WorkspaceQuery` where they still apply. The selected local workspace keeps its configured source code repository identity. Setup accepts the branch, pins its head, and persists both. Webhook filtering and scan queries read the same tracked branch. A repeated setup with the same source code repository and branch returns the original revision. A different target is a configuration conflict.

```ts
/** Identifies exact bytes in the worker-owned artifact store. */
type ArtifactDigest = string & { readonly artifactDigest: unique symbol };

/** Identifies source independently of a mutable branch tip. */
interface PinnedSourceCodeRepository {
  readonly sourceCodeRepository: SourceCodeRepositoryDescriptor;
  readonly branch: string;
  readonly commit: string;
}

/** Identifies a durable analysis run at one workspace revision. */
interface AnalysisRunReference {
  readonly workspaceId: string;
  readonly runId: string;
  readonly source: PinnedSourceCodeRepository;
}

/** Supplies one set of locally indexed source bytes by verified object identity. */
interface PinnedSourceCodeRepositorySource {
  /** Verifies installation access and writes an exact tracked-tree inventory. */
  inventory(run: AnalysisRunReference, signal: AbortSignal): Promise<ArtifactDigest>;
  /** Reads the requested regular tracked file from this inventory and revision. */
  readFile(input: {
    readonly run: AnalysisRunReference;
    readonly inventory: ArtifactDigest;
    readonly path: string;
    readonly signal: AbortSignal;
  }): Promise<Uint8Array | undefined>;
}

/** Describes the immutable inventory and any available index at that commit. */
interface IndexedRevision {
  readonly run: AnalysisRunReference;
  readonly inventory: ArtifactDigest;
  readonly index: ArtifactDigest | null;
  readonly registry: ArtifactDigest;
  readonly projectScopeIds: readonly string[];
}

/** Identifies one scoped selection or extraction attempt and its exact request. */
interface TaskAttempt {
  readonly run: AnalysisRunReference;
  readonly scopeId: string;
  readonly taskId: string;
  readonly attemptId: string;
  readonly mode: 'select' | 'extract';
  readonly request: ArtifactDigest;
  readonly submissionKey: string;
  readonly selection: ArtifactDigest | null;
}

/** Locates the one managed turn whose artifact can satisfy an attempt. */
interface ManagedTurn {
  readonly sessionId: string;
  readonly turnId: string;
}

/** Separates waiting, checked artifact availability, and terminal service outcomes. */
type ManagedOutcome =
  | { readonly kind: 'waiting' }
  | { readonly kind: 'completed'; readonly artifact: ArtifactDigest }
  | { readonly kind: 'failed'; readonly retryable: boolean; readonly reasonCode: string };

/** Isolates managed API calls and keeps provider types out of the application. */
interface ManagedExtractionPort {
  /** Finds or creates an input-free session for this attempt's opaque metadata key. */
  reserve(attempt: TaskAttempt, signal: AbortSignal): Promise<string>;
  /** Resumes or submits the root turn in the recorded session using the saved key. */
  start(input: {
    readonly attempt: TaskAttempt;
    readonly sessionId: string;
    readonly signal: AbortSignal;
  }): Promise<ManagedTurn | undefined>;
  /** Reads the state and expected artifact of the recorded root turn. */
  observe(turn: ManagedTurn, signal: AbortSignal): Promise<ManagedOutcome>;
}

/** Binds a completed root turn and candidate bytes to an indexed revision. */
interface CheckExtractionCandidate {
  readonly indexed: IndexedRevision;
  readonly attempt: TaskAttempt;
  readonly turn: ManagedTurn;
  readonly artifact: ArtifactDigest;
}

/** Returns independently admitted records and gaps or a rejected artifact reason. */
type ExtractionAdmissionResult =
  | { readonly kind: 'admitted'; readonly records: ArtifactDigest; readonly coverage: ArtifactDigest }
  | { readonly kind: 'rejected'; readonly reasonCode: string };

/** Checks a candidate artifact under the exact registry and pinned source rules. */
declare class ExtractionAdmission {
  check(input: CheckExtractionCandidate, signal: AbortSignal): Promise<ExtractionAdmissionResult>;
}

/** Distinguishes a first publication, later comparison, and enrichment at a pinned commit. */
type SourceCodeRepositoryPublicationBasis =
  | { readonly kind: 'initial' }
  | { readonly kind: 'retry'; readonly priorPublicationId: string }
  | { readonly kind: 'integration'; readonly integration: AcceptedIntegration;
      readonly beforeGraph: ArtifactDigest; readonly checkedAgainstPublicationId: string | null };

/** Carries checked fragments and coverage into an atomic publication decision. */
interface CommitSourceCodeRepositoryPublication {
  readonly run: AnalysisRunReference;
  readonly graph: ArtifactDigest;
  readonly coverage: ArtifactDigest;
  readonly expectedWorkspaceVersion: number;
  readonly expectedCurrentPublicationId: string | null;
  readonly attemptFence: string;
  readonly basis: SourceCodeRepositoryPublicationBasis;
}

/** Commits publication and its durable outcome against the checked base. */
interface SourceCodeRepositoryPublicationWriter {
  commit(input: CommitSourceCodeRepositoryPublication):
    'published' | 'comparison-only' | 'historical' | 'already-published' | 'stale';
}

/** Requests recovery of one failed scope at its existing pinned revision. */
interface RetryAnalysisInput {
  readonly sessionId: string | null;
  readonly workspaceId: string;
  readonly commit: string;
  readonly scopeId: string;
  readonly signal: AbortSignal;
}

/** Reports a queued request, existing work, safe block reason, or denied command. */
type RetryAnalysisResult =
  | { readonly kind: 'queued' | 'already-pending' }
  | { readonly kind: 'blocked'; readonly reason: string }
  | { readonly kind: 'denied' };

/** Configures the connected repository and requests scoped recovery under the current grant. */
declare class WorkspaceCommands {
  /** Resolves the selected branch and persists the starting revision and work atomically. */
  configure(input: {
    readonly sessionId: string | null;
    readonly workspaceId: string;
    readonly repositoryId: string;
    readonly branch: string;
    readonly signal: AbortSignal;
  }): Promise<ConfigureResult>;
  /** Queues or reuses eligible recovery after checking the current maintainer grant. */
  retryAnalysis(input: RetryAnalysisInput): Promise<RetryAnalysisResult>;
}

/** Identifies the pipeline phase associated with a scope outcome. */
export enum AnalysisPhase {
  Inventory = 'inventory',
  Index = 'index',
  Selection = 'selection',
  Extraction = 'extraction',
  Verification = 'verification',
}

/** Describes work progress or the evidence coverage established for a scope. */
export enum AnalysisScopeStatus {
  Queued = 'queued',
  Running = 'running',
  Checked = 'checked',
  Unresolved = 'unresolved',
  Unsupported = 'unsupported',
  Unexamined = 'unexamined',
  Failed = 'failed',
}

/** Gives the coverage panel readable, authorized state for a single scope. */
interface AnalysisScopeView {
  readonly id: string;
  readonly label: string;
  readonly commit: string;
  readonly phase: AnalysisPhase;
  readonly status: AnalysisScopeStatus;
  readonly reason: string | null;
  readonly recovery: 'none' | 'eligible' | 'pending' | 'blocked';
}

/** Passes coverage and the authorized retry action into the workspace surface. */
interface AnalysisCoverageProps {
  readonly scopes: readonly AnalysisScopeView[];
  readonly canRetry: boolean;
  readonly onRetry: (scope: { readonly commit: string; readonly scopeId: string }) => void;
}
```

Define `AnalysisPhase` and `AnalysisScopeStatus` once in `domain/repository-analysis.ts`. Use their members in the worker, persistence adapters, and fixtures. Derive validation in `view-contract.ts` from the same enums and expose them through that contract to the UI. Keep the existing string values in stored data and API responses.

The existing setup POST takes `{ branch }`. The retry POST takes `{ commit, scopeId }`. Both derive workspace and repository authorization on the server. `WorkspaceQueries.read` extends the existing query union with `files` and `components`, using an exact publication or starting inventory, optional parent and cursor, and bounded results. Revision comparisons and evidence requests retain their explicit revision and side. Published-map requests carry the publication ID with the existing claim and revision coordinates so a same-commit retry cannot substitute an excerpt. Scope labels come from checked source and safe recovery reasons come from stored failure codes.

Use the [task, selection, and fragment schema files](../../.agents/skills/extract-semantic-model/assets/schemas) as the transport authority. Compile those schemas from the versioned bundle. The application validates request and result identity and selected ontology closure. An independent evidence check uses the scoped pinned bytes, symbol and configuration bindings, canonical ontology rules, and the required shape and integrity checks. An IRI or valid span alone establishes neither the relationship nor the behavior. Unknown or unsupported claims yield gaps. The same canonical entity can appear in more than one fragment. Reconcile only identity-compatible claims and retain guards, occurrence identities, and evidence roles.

Store the run and its scope outcomes in SQLite. Keep logical tasks and attempts separate. Use a unique active attempt per workspace, revision, scope and task, with one recorded session and root turn per attempt. Derive a stable scope and claim identity from source and ontology ownership. Deduplicate artifacts by digest within authorized workspace storage. Store indexed file paths and bounded graph records by revision or publication ID so browsing and expansion can use pages. Stage graph data and seal it before a short SQLite transaction attaches it to the visible publication. A unique source-revision key is insufficient here. Keep immutable publication generations and the current pointer so a same-commit retry can enrich the map while earlier evidence remains addressable.

## Call stack

1. **Connect.** Setup route → `WorkspaceCommands.configure` → current maintainer grant → GitHub branch resolution at exact commit → `ArchitectureWorkspace.configure` → SQLite writer saves the aggregate, grant, and run in one transaction. Recheck the local grant inside the write. Existing setup is idempotent for the same target. Reject mismatched repository or branch, denied access, and unresolved heads before queuing work.
2. **Inventory and index.** `AnalysisWorker.runDueWork` → lease due run → installation access → fetch and pin Git objects → enumerate the complete tracked tree and content identities → discover packages and runtime entry points → index supported projects in a pinned, isolated SCIP process. Read regular files by verified object identity. Inventory symlinks, submodules, binaries, excluded files, and unsupported projects as tracked paths. Record unavailable dependencies or build context as coverage gaps. Stage and verify the inventory before Files reports it ready. The program does not evaluate target scripts for project discovery. [SCIP indexer requirements](https://github.com/sourcegraph/scip-typescript#quick-start)
3. **Dispatch and recover.** Plan bounded per-scope selection, then extraction with the accepted selection digest. The worker rechecks installation access before sending source, reserves an attempt, and creates a non-streaming session with opaque attempt metadata and no initial turn. Persist the session ID before staging scoped source and starting work. If creation returned ambiguously, reconcile by the exact metadata and let a fenced write choose one session. Only that session receives input. Submit the root message with the persisted `Idempotency-Key`. Recover a missing turn ID from the saved turn records for the session. Release the database lease during remote execution. Poll for the exact root turn, check its outcome, and retrieve the artifact by turn and expected path. Reject stale or mismatched results. [Session creation](https://developers.openai.com/api/reference/resources/beta/subresources/agents/subresources/sessions/methods/create) · [Session lookup](https://developers.openai.com/api/reference/typescript/resources/beta/subresources/agents/subresources/sessions/methods/list) · [Idempotent input](https://developers.openai.com/api/docs/guides/agents-api/sessions#continue-or-steer-the-work) · [Artifact retrieval](https://developers.openai.com/api/docs/guides/agents-api/environments/files)
4. **Admit, publish, and retry.** Decode the artifact, check its pinned inputs, validate relationships and evidence, reconcile checked fragments, and invoke the domain publication rule. Publish only after all planned initial scopes have outcomes and verified content exists. Atomically verify the attempt fence, pinned revision, expected workspace version, and current publication pointer before admitting a generation. The retry route checks current maintainer permissions again, targets the stored failed scope and pinned commit, and atomically reuses pending work or schedules one eligible attempt. The read adapter uses the authorized SQLite snapshot to project safe coverage, Files and Components pages, and the selected publication's evidence. Viewport, expansion, and focus belong to the browser. Background updates refresh data while retaining selection.
5. **Integrate.** Signed delivery intake → durable receipt → scan or periodic GitHub history reconciliation → exact landed pair and attributed comparison → managed investigation of affected scopes. Evaluate invalidation against changed blobs, checked dependencies and unresolved lookups, including changes to mounts, imports, and configuration. Re-establish reused evidence at the new commit. Widen scope when invalidation is uncertain. An independently supported comparison may publish for its own pair. Advance the repository pointer only when the comparison starts from the current revision and the affected map has coherent coverage. An older retry may add historical evidence when eligible. Preserve the newer pointer.

The schema migration preserves earlier pinned publications and existing grants, receipts, and comparisons. Mark pre-cutover area publications as historical if present. Map a legacy publication to its original revision and payload. Start whole-repository onboarding from a verified commit and fence legacy pending analysis so it does not enter the managed queue without a new scoped request. Apply the configuration, worker, and API switch together.

## Test plan

| Test | Boundary and fixture | Pass criterion |
|---|---|---|
| `pins repository and branch before the browser closes` | Setup POST and SQLite | Replay authorized public and private setup. Advance branch head after acceptance. Verify persisted commit, one job, maintainer checks, and denial for incorrect origin, role, or repository. CONF-001, CONF-002, CONF-015. |
| `inventories every tracked path and indexes supported projects` | Git fixture with two TypeScript projects, shared imports, symlink, submodule entry, and unsupported utility | Compare paged Files against the exact Git tree. Interrupt inventory. Unsupported and unavailable scopes yield distinct coverage. Confirm the representative [first-party binding checks](managed-extraction-tickets/01-connect-and-index.md#test-plan). CONF-016. |
| `recovers managed submission and only admits the expected turn` | SDK adapter transport fixture | Interrupt after session creation and input submission. Recover by metadata, recorded session and stable key. Repeat a completed event, wrong turn, unauthorized source access, and absent or invalid artifact. Verify one logical result and no secondary inference. CONF-011, CONF-018. |
| `checks claim correspondence and preserves unresolved bindings` | Admission boundary and approved registry fixtures | Use a known alias, wrong same-name receiver, type-only import, rejected guard, unresolved table, and stale span. Test the Narys #5 `processed`/`idle` guard with one altered branch witness. Exact expected terms and evidence or a defined gap. CONF-017, CONF-018, AC-01, AC-03. |
| `publishes partial results and coalesces retry without rewinding` | SQLite writer, workspace routes, and an eligible maintainer | Fail a scope, publish checked work, race manual and automatic retries, and interrupt a write. Reopen to prior evidence through its original publication. Finish an older retry after a newer publication. Deny viewer and revoked-maintainer retry. CONF-017, CONF-020, PROP-001 through PROP-003, AC-02. |
| `processes an integration from the configured branch and recovers missing receipts` | Signed webhook and history fixtures, then the pinned Narys #5 pair | Check non-default tracked branch, duplicate and reordered receipts, periodic recovery, independent later comparison, and continuity through the earlier gap. Compare the affected workflow after a binding change with a clean build at the same commit. CONF-003 through CONF-008, CONF-014, CONF-019, AC-01, AC-03. |
| `inspects coverage and pinned evidence with the keyboard` | Storybook using app components, then local browser | Render setup, indexing, retrying, partial and resolved states. Switch Files and Components, open a relationship and failure, retry, and keep focus and selection through updates. Check live region and viewer or guest read behavior. Compare Storybook with the running app. CONF-007, CONF-013, CONF-016, CONF-020. |

Revalidate [PROP-001](../verification/PROP-001-revision-bound-disclosure.md), [PROP-002](../verification/PROP-002-atomic-publication.md), and [PROP-003](../verification/PROP-003-contiguous-map-advancement.md) against the new publication and query paths. Use an isolated failing witness for wrong publication binding, duplicate admission or late pointer regression. The integrated acceptance also needs one real managed run through the normal application path and a different TypeScript stack. Offline fixtures verify the boundaries independently. Use the repository's existing build, unit, integration, browser, lint, type, boundary and formatting checks. The cutover covers this TypeScript profile and the accepted release scope.

## Least confident decisions

| Decision to verify | Proposed resolution | Consequence if the check fails |
|---|---|---|
| Managed session recovery and hosted bundle | Verify the pinned SDK against a small authorized source fixture. Interrupt after reserve and submit, recover the root turn and expected artifact, and verify bounded source staging. Keep one selected session per attempt. | Hold managed transport implementation approval for any recovery guarantee the provider cannot support. |
| Independent semantic proof | Verify the minimal rule and shape coverage needed for the real Narys #5 behavior and the alternate TypeScript workflow before freezing the checker implementation. Keep unproved terms and bindings visible as gaps. | Return to this design if the release workflow needs stronger evidence or a different normative rule. |
| TypeScript index environment | Use the version-pinned isolated worker and verify the binding witnesses in the [#11 acceptance check](managed-extraction-tickets/01-connect-and-index.md#acceptance-criteria). The index must support the named first-party links without running repository scripts. Installed or vendored library internals are outside the map. | If compiler context prevents a required first-party binding, record the gap and hold acceptance. A usable partial index can supply verified first-party evidence for #12. |
| Coverage and retry interaction | Render the planned states using production component contracts. Review keyboard recovery and source inspection across a background update. | Resolve any material interaction issue before integrating the affected state. |

This is the program design draft for review. Approval authorizes ticket definition. The existing standards, compatible cutover baseline, and rendered review apply to dependent production work.
