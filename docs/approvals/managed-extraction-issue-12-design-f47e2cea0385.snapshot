# Repository-wide semantic mapping for issue #12

**Local program design for approval.** Draft PR #16 head and comparison implementation `0c4ec008b730e607aa58bcb43212d422bc569111`. Apply baseline `0ce4779a7d9c`, approved CONF-026 amendment `fc4a25a30617`, prior design `93586e0dd485`, and ticket `d7bfdae36f68`. This draft replaces their discovery, scheduling, transport, and recovery mechanics where specified below. The previous supervised allocation is exhausted. This draft grants no implementation or live-run authorization. [Issue #12](https://github.com/matejpalenik/narys/issues/12) · [Draft PR #16](https://github.com/matejpalenik/narys/pull/16) · [Baseline](../approvals/managed-extraction-issue-12-baseline.md) · [Approved source case](../approvals/managed-extraction-issue-12-conf-026-fc4a25a30617.snapshot) · [Prior design](../approvals/managed-extraction-issue-12-design-93586e0dd485.snapshot) · [Prior ticket](../approvals/managed-extraction-issue-12-ticket-d7bfdae36f68.snapshot)

The deliverable is one expandable, source-backed graph of the eligible first-party source at the accepted revision. Inventory, index membership, hosted examination, and claim admission measure different kinds of coverage. Workflows are paths through the verified graph. The four live workflows test the breadth and connectedness of that graph. They do not determine the planner's scope. [SPEC-016, SPEC-024–029, SPEC-031–040 and CONF-021–026](../../SPEC.md) · [Managed runtime](../adr/adr-0022-managed-codex-extraction.md) · [Index and evidence](../adr/adr-0023-repository-index-and-semantic-extraction.md) · [Repository and branch selection](../adr/adr-0024-select-repository-and-tracked-branch.md)

### Comparison evidence

| Boundary | Observed on the cancelled manual run at `0c4ec00` | Design response |
| --- | --- | --- |
| Planning | The first bundle owned 50 files and staged 66 at 399,949 source bytes. It spawned 17 transitive-import jobs and one candidate-page job. The import jobs planned 369 file placements across 68 distinct paths. | Own each eligible source region once. Page through structural hints locally. Schedule a follow-up for concrete remaining source work or a specific missing proof. |
| Staging and model | Fresh selection and extraction sessions restaged overlapping inputs. The local run had 18 associated hosted sessions. An auth/backend proposal existed. Another selection named the wrong scope. | Verify and persist a compatible selection before reuse. Stage range manifests and bind each result to a submitted turn. Separate planned, sent, proposed, and admitted facts. |
| Admission | Six relationships from two investigations were verified. A 27-line SQLite span invalidated a fragment containing auth/backend proposals. A separate setup route cited 55 lines and also failed the span check. The current rule map lacks a POST configure-permission check. | Verify evidence per claim after passing request identity checks. Check the actual configure call and gate as an independent proof. A successful provider turn alone has no graph effect. |
| Recovery | The saved receipts include organization usage-limit failure and an unrelated failed container returning files API 409. The old staging retry classified the latter as waiting. The local run was held with 15 follow-ups still pending and published no graph. | Check session and environment failure before staging. Persist service blocks and retry decisions. Preserve the cancelled receipts for diagnosis. |

The manual pin is diagnostic. The original run, artifacts, and hold remain evidence. Report the latest work separately from these observations. The live acceptance fixture comes from the approved CONF-026 recipe below.

## Files

Paths in the app table are relative to `apps/narys`. Paths marked **new** are proposed. Reuse the current worker, picker, view contracts, and adapters as the public entry points.

| File or existing owner | Planned responsibility |
| --- | --- |
| `src/feature/architecture/application/repository-analysis.ts`, `repository-analysis-contract.ts` in the same directory | Keep initial inventory acceptance and the pinned Files path. Hand off keyset pages of eligible projects and source identity, policy, and index manifests. Expose incremental eligible-source and compiler-membership counts. |
| `src/feature/architecture/infrastructure/analysis/repository-analysis-policy.ts`, `onboarding-discovery.ts`, `scip-repository-index.ts` in the same directory | Preserve configured folders, the ignore veto, supported project detection, and the 66-project recovery path. Page compiler project membership and SCIP postings by stable key. Record separately the TypeScript compiler's resolved, runtime-relevant first-party imports and SCIP definitions and occurrences. Report unsupported and missing context precisely. |
| `src/feature/architecture/infrastructure/analysis/pinned-git-source.ts`, `local-extraction-artifacts.ts` in the same directory | Read exact Git blobs as streams and authorized ranges. Use existing scratch and artifact storage with immutable, digest-verified writes and bounded reads. Keep Git fetch and index isolation and the existing user-facing Files reader. |
| `src/feature/architecture/domain/repository-mapping.ts` **new**, `application/extraction-ports.ts` in the feature | Own the mapping identities, source and work dispositions, and lease-guarded transitions. Keep existing product and provider-independent identity types. Define the existing application ports' new methods for pages, admission, and managed receipts. |
| `src/feature/architecture/infrastructure/analysis/investigation-plan.ts`, `extraction-bundle.ts` in the same directory | Replace file-closure investigation planning with durable region ownership, range packing, bounded structural hints, and evidence-driven work. Validate exact manifests, selection applicability, and scoped staging inputs. Compute candidate and source cursors locally. |
| `src/feature/architecture/application/repository-analysis.ts` (`RepositoryExtraction`), `extraction-admission.ts` in the same directory | Lease and advance the durable plan, select modules when needed, stage and reconcile exact attempts, verify results, and page composition. Keep project attempts and provider attempts separate. |
| `src/feature/architecture/infrastructure/analysis/extraction-verifier.ts`, `onboarding-claim-rules.ts`, `onboarding-workflow-evidence.ts` in the same directory | Independently check selection, proposal envelopes, evidence, and claim correspondence. Join cross-assignment evidence locally. Add the approved auth/backend proof for the POST setup gate. Keep other onboarding proof recipes and their counterexamples. |
| `src/feature/architecture/infrastructure/inference/managed-codex-adapter.ts`, `infrastructure/runtime/analysis-worker-runtime.ts` in the feature | Use the OpenAI TypeScript SDK for exact attempt/session/turn reconciliation. Separate remote errors from upload readiness. Keep the existing worker composition and trusted environment policy. |
| `src/feature/architecture/infrastructure/stores/extraction-store-sqlite.ts`, `infrastructure/adapters/sqlite/schema-sqlite.ts` in the feature | Add indexed durable work and attempt records, guarded page commits, staged graph composition, and run versioning. Retain the current publication reader and source authorization. |
| `src/feature/architecture/infrastructure/migrations/sqlite/0014_batched_repository_mapping.sql` **new**, matching `meta/0014_snapshot.json` and `meta/_journal.json` | Add version 2 state and hold unfinished incompatible state without modifying its receipts or published output. Exercise migration against isolated SQLite. |
| `src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite.ts`, `src/feature/architecture/ui/analysis-coverage.tsx`, `evidence-panel.tsx` in the UI directory | Reuse authorized revision and publication queries and the existing coverage display. Map new internal reasons to the existing states and make authorized affected paths inspectable. Keep expansion, selection, and viewport state in their current owners. Bound previews in the existing evidence panel and preserve navigation to the authorized full range. |
| `tests/integration/managed-extraction-protocol.test.ts`, `legacy-extraction-upgrade.test.ts`, `pinned-git-source.test.ts`, `pinned-onboarding-handoffs.test.ts`, `onboarding-source-evidence.test.ts`, `workspace-properties.test.ts` in that directory | Exercise the normal worker path, wire protocol, additive migration, exact range reads, handoffs, and formal properties. Add a generated non-Narys TypeScript recorder fixture under `tests/fixtures/batched-repository.ts`. |
| `tests/unit/repository-extraction-recovery.test.ts`, `managed-codex-adapter.test.ts`, `managed-extraction.test.ts` in that directory, `tests/browser/managed-repository.spec.ts` | Cover attempt transitions, provider outcomes, evidence isolation, and the actual UI entry point. Use the existing Storybook compositions for comparison. Add a story in the existing catalog only if an affected state has no equivalent. |

### Cleanup inventory

Use the callers below to verify removal in the implementation candidate. Remove superseded code and tests in the same change once the new path proves the corresponding behavior. Retain existing evidence and supported compatibility callers.

| Owner and current symbol | Remaining callers and retirement condition |
| --- | --- |
| `investigation-plan.ts` — `InvestigationPlan.prepare`, `prepareFollowUp`, `binding`, `investigationFileLimit`, `investigationByteLimit` | `ExtractionBundle` consumes the old plan and per-file closure outputs. Replace those calls with range assignment and keyed binding work. Remove recursive per-file expansion, blanket whole-file skips and fixed coverage gates, and tests asserting the old truncation. Preserve the tests that prove isolation, byte accounting, and cursor continuation. |
| `extraction-bundle.ts` — `prepare`, `postingTargets`, `request`, `stage`, `source`, `extractionEvidenceSpanLimits` | `ExtractionAdmission`, `ExtractionVerifier` and the managed adapter read these inputs. Keep the independent compiler import, assignment, and cross-project checks. Retire the version 1 whole-file bundle producer, first-ranked candidate assumptions, blanket span limits, and whole-selection artifact uploads for each batch. Confine old format interpretation to the supported historic read/diagnostic route. |
| `repository-analysis.ts` — `advanceAttempt`, `finishInvestigation`, `continueAssignedWork` | The current worker uses these to chain required selection and extraction and append child investigations. Switch the worker once to the version 2 queue and profile lookup. Remove old array and cursor scheduling, repeated mandatory selection, and the fixed deadline as a catch-all. Keep bounded progress and the existing independent authorization checks. |
| `managed-codex-adapter.ts` — `reserveSession`, `startTurn`, `stageBatch`, `rootTurn`, `stagingPending`, `observeTurn` | The worker uses the adapter for managed I/O. Preserve reusable exact acknowledgments. Remove the singleton-root assumption and generic treatment of 409 as a staging wait after exact turn correlation and terminal-provider branches have coverage. |
| `extraction-verifier.ts` — `spans`, `matches`, `verifySelection`, `verifyFragment` | `ExtractionAdmission` calls both verifiers. Preserve version, digest, task and ontology checks. Replace fragment-wide rejection for a bad in-assignment evidence dependency. Replace the old 26/27-line limit test with independent semantic validity, identity rejection, and claim isolation controls. |
| `extraction-admission.ts` — `compose`, and `extraction-store-sqlite.ts` — `savePreparation`, `saveInvestigation`, `investigationOutcomes`, `stageProjection`, `publish` | The extraction worker calls these before publication. Replace active scope-array writes, full-run receipt reloads, and graph recomputation per page with keyed page transactions. Keep the sealed-reader contract and the role of `publish` as the transactional pointer fence. Keep historical tables where version 1 publications or diagnostics need them. |
| `analysis-worker-runtime.ts` — `runWorkspaceWorkerOnce` wiring for legacy `AnalysisWorker`, `MergeAnalysisWorker` and `TanStackAiAdapter`; `workspace-runtime.ts` legacy environment fallback; `src/config/environment.ts`, `src/config/worker-environment.ts` | Keep actual branchless/legacy workspace and merge callers until an approved migration or retirement in #14. Remove the unreferenced `workspaceConfiguration` helper after candidate-wide caller search. Keep the README picker instructions to omit `NARYS_REPOSITORY_ID` and `NARYS_REPOSITORY_BRANCH`. Remove any stale picker prerequisite elsewhere that requires those settings. Confirm old and new workspaces retain their valid callers before dropping an env parser, runtime route, package, or fixture. |

### Contract and documentation reconciliation

- **Extraction skill.** Version `.agents/skills/extract-semantic-model/SKILL.md`, `assets/schemas/task-request.schema.json`, `selection.schema.json`, `semantic-fragment.schema.json` in that schema directory, and `references/module-selection.md`, `graph-contract.md`, `evaluation.md` in the skill. Define range manifests, profile applicability, paged dispositions, and compact follow-up keys. Keep the federated catalog and ontology vocabulary unchanged. Keep old artifacts interpretable with their version. [Skill](../../.agents/skills/extract-semantic-model/SKILL.md)
- **Active design and operators.** When this design is approved, link the immutable replacement from `managed-repository-extraction-program-design.md` and `managed-extraction-tickets/02-publish-initial-map.md` in this epic directory. Remove duplicate active sequencing and stale limits. Align `ARCHITECTURE.md` implementation status and `README.md` configuration, progress, and recovery guidance with the actual candidate. Keep the picker, Code map, inspector and viewport contracts in `EXPERIENCE.md` and `DESIGN.md`. Update forward references and anchors where necessary. Preserve recorded approvals, previous design snapshots, and the cancelled run's comparative evidence. [Current program design](managed-repository-extraction-program-design.md) · [Local issue record](managed-extraction-tickets/02-publish-initial-map.md) · [Repository setup](../../README.md)
- **Verification and GitHub.** Synchronize the three PROP manifests and their explanatory documents with exact candidate commands, digests and failing witnesses after implementation. Replace the stale Issue #12 acceptance and implementation text with the wording in Test plan, retaining dependencies and approval/evidence history. Update the draft PR description after authorization and after observed implementation and checks. Keep release and scope decisions in their canonical records. [PROP-001](../verification/PROP-001-revision-bound-disclosure.md) · [PROP-002](../verification/PROP-002-atomic-publication.md) · [PROP-003](../verification/PROP-003-contiguous-map-advancement.md)

## Types and signatures

Proposed declarations describe the changed contracts. Reuse the existing `AnalysisRunReference`, `PinnedSourceCodeRepository`, `ArtifactDigest`, and `ExtractionLease` types. The run reference carries workspace, accepted repository and commit. Durations and wall-clock timestamps use milliseconds. Durable pages use keyset cursors. A profile certificate, assignment, provider receipt, or artifact reference carries its owning run through its input or persisted key.

```ts
/** Identifies exact bytes in a tracked file at the run's accepted revision. */
interface SourceRange {
  readonly path: string;
  readonly blobId: string;
  /** Inclusive byte offset in the original UTF-8 blob. */
  readonly startByte: number;
  /** Exclusive byte offset in the original UTF-8 blob. */
  readonly endByte: number;
}

/** Binds one deterministic project and policy/index snapshot to the accepted run. */
interface MappingProject {
  readonly run: AnalysisRunReference;
  readonly projectId: string;
  readonly configPath: string;
  readonly inventory: ArtifactDigest;
  readonly policy: ArtifactDigest;
  readonly index: ArtifactDigest;
}

/** Partitions a file into immutable, singly owned source regions. */
interface OwnedSourceRegion {
  readonly regionId: string;
  readonly projectId: string;
  readonly range: SourceRange;
  readonly symbolAnchors: readonly string[];
}

/** Identifies one semantic occurrence and the still-missing evidence role. */
interface BindingNeed {
  readonly bindingId: string;
  readonly ruleId: string;
  readonly callerOccurrenceId: string;
  readonly executionContextId: string;
  readonly missingRole: string;
  readonly targetSymbolId?: string;
  readonly candidateRange?: SourceRange;
}

/** Identifies compatible selection inputs from independently established capabilities. */
interface OntologySelectionKey {
  readonly project: MappingProject;
  readonly authorityBoundary: string;
  readonly runtimeCapabilityDigest: ArtifactDigest;
  readonly catalog: ArtifactDigest;
  readonly skill: ArtifactDigest;
  readonly protocolVersion: number;
}

/** Carries the checked module closure and identifies the local selection proof. */
interface AcceptedOntologySelection {
  readonly key: OntologySelectionKey;
  readonly certificate: ArtifactDigest;
  readonly proof: ArtifactDigest;
  readonly selectedModuleDigests: readonly ArtifactDigest[];
}

/** Seals the exact scope and proof obligations visible to one hosted turn. */
interface MappingAssignment {
  readonly assignmentId: string;
  readonly project: MappingProject;
  readonly workId: string;
  readonly primary: readonly OwnedSourceRegion[];
  readonly readable: readonly SourceRange[];
  readonly needs: readonly BindingNeed[];
  readonly selection?: AcceptedOntologySelection;
  readonly manifest: ArtifactDigest;
}

/** Records evidence or the precise reason a planned unit has no checked finding. */
type WorkDisposition =
  | { readonly state: 'pending'; readonly reason: string }
  | { readonly state: 'examined'; readonly receipt: ArtifactDigest }
  | { readonly state: 'unresolved'; readonly receipt: ArtifactDigest; readonly reason: string }
  | { readonly state: 'terminal-gap'; readonly phase: string; readonly reason: string };

/** Represents a restartable read of rows ordered by stable persisted keys. */
interface MappingPage<T> {
  readonly items: readonly T[];
  readonly after?: string;
}

/** Binds a hosted attempt and its exact, recoverable submission identity. */
interface SubmissionIntent {
  readonly attemptId: string;
  readonly assignmentId: string;
  readonly request: ArtifactDigest;
  readonly sendIdentity: string;
  readonly reservationMetadata: string;
  readonly sessionId?: string;
  readonly environmentGeneration?: string;
  readonly rootTurnId?: string;
}

/** Binds acknowledged files to the bytes sent and the specific remote environment. */
interface UploadAcknowledgment {
  readonly attemptId: string;
  readonly environmentGeneration: string;
  readonly attachmentPath: string;
  readonly bytes: ArtifactDigest;
  readonly providerFileId?: string;
}

/** Identifies a result eligible for independent envelope and source checks. */
interface ManagedResult {
  readonly attemptId: string;
  readonly sessionId: string;
  readonly rootTurnId: string;
  readonly resultArtifact: ArtifactDigest;
}

/** Persists the timing and retry decision for the current phase of an attempt. */
interface AttemptSchedule {
  readonly consecutiveFailures: number;
  readonly lastProgressAt: number;
  readonly nextCheckAt: number;
  readonly deadlineAt: number;
  readonly reason?: string;
}

/** Classifies observations so transport failures do not masquerade as unfinished staging. */
type ManagedObservation =
  | { readonly state: 'provisioning' | 'running' | 'transport-retry'; readonly nextCheckAt: number }
  | { readonly state: 'accepted'; readonly turnId: string }
  | { readonly state: 'result'; readonly result: ManagedResult }
  | { readonly state: 'replace-attempt'; readonly reason: string }
  | { readonly state: 'blocked'; readonly reason: string; readonly nextCheckAt?: number }
  | { readonly state: 'terminal'; readonly reason: string };

/** Reads only ranges authorized for the exact accepted assignment. */
interface PinnedRangeReader {
  /** Checks run, repository, authority, manifest, and blob before returning original bytes. */
  readRange(assignment: MappingAssignment, range: SourceRange, signal: AbortSignal): Promise<Uint8Array>;
}

/** Advances discovery and packs already planned, scoped work within a tick or turn. */
interface MappingPlanner {
  /** Reads owned source and bounded structural context after the committed cursor. */
  discover(project: MappingProject, after: string | undefined, signal: AbortSignal): Promise<MappingPage<OwnedSourceRegion>>;
  /** Seals primary work and eligible context and leaves overflow for a later assignment. */
  prepare(workId: string, selection: AcceptedOntologySelection | undefined, signal: AbortSignal): Promise<MappingAssignment>;
}

/** Performs one external operation or observation for the persisted intent. */
interface ManagedMappingAttempt {
  /** Finds the session or turn before resubmitting and detects the exact terminal attempt. */
  reconcile(intent: SubmissionIntent, signal: AbortSignal): Promise<ManagedObservation>;
  /** Stages one immutable item and returns a receipt once the upload is acknowledged. */
  stage(intent: SubmissionIntent, path: string, input: ArtifactDigest, signal: AbortSignal): Promise<UploadAcknowledgment>;
  /** Sends the persisted request under the same idempotency key and session when retried. */
  submit(intent: SubmissionIntent, signal: AbortSignal): Promise<ManagedObservation>;
}

/** Records the validated result independently of stale and unusable claim dependencies. */
interface CheckedMappingPage {
  readonly receipt: ArtifactDigest;
  readonly admittedFacts: readonly ArtifactDigest[];
  readonly remainingBindings: readonly BindingNeed[];
  readonly dispositions: ReadonlyMap<string, WorkDisposition>;
  readonly nextOutputKey?: string;
}

/** Validates exact source evidence and the approved rules before anything enters the graph. */
interface MappingVerifier {
  /** Checks source support, applicability, catalog identity and dependency closure. */
  checkSelection(assignment: MappingAssignment, result: ManagedResult, signal: AbortSignal): Promise<AcceptedOntologySelection>;
  /** Checks a bounded result page and returns the claims that actually passed. */
  checkResult(assignment: MappingAssignment, result: ManagedResult, after: string | undefined, signal: AbortSignal): Promise<CheckedMappingPage>;
}

/** Persists scoped work and verified effects behind the existing fenced run lease. */
interface MappingProgressStore {
  /** Commits discovered ownership and the cursor together, or aborts on a stale lease. */
  saveDiscovery(lease: ExtractionLease, project: MappingProject, page: MappingPage<OwnedSourceRegion>): boolean;
  /** Claims a ready primary or supporting item under the project concurrency rule. */
  takeWork(lease: ExtractionLease, now: number): string | undefined;
  /** Commits exact intent, acknowledgments, or an observed receipt with a compare-and-set. */
  saveAttempt(lease: ExtractionLease, intent: SubmissionIntent, schedule: AttemptSchedule, receipt?: UploadAcknowledgment | ManagedObservation): boolean;
  /** Commits checked records, disposition updates and deduplicated follow-up keys atomically. */
  commitCheckedPage(lease: ExtractionLease, assignment: MappingAssignment, page: CheckedMappingPage): boolean;
  /** Appends one deterministic private graph page or resumes at the committed generation cursor. */
  stageGraphPage(lease: ExtractionLease, generation: ArtifactDigest, after?: string): MappingPage<ArtifactDigest>;
  /** Makes the sealed generation visible only if the expected workspace and plan still match. */
  publishSealed(lease: ExtractionLease, generation: ArtifactDigest): boolean;
}
```

The SQLite run row owns format, workspace/pin identity, plan version and discovery seal. Index `repository_mapping_project` by run and project, `repository_mapping_region` by run, owner and ordered file range, `repository_mapping_work` by run, disposition, due time and unique work key, and `repository_mapping_attempt` by work and attempt ordinal. Store the accepted profile reference with the project and index its compatibility key. Keep receipt bodies and immutable payloads in the existing artifact store. Acknowledgment manifests are immutable and can be appended in bounded checkpoint pages. Stage admitted facts and their occurrence/evidence keys in private indexed rows for the current generation. Extend the current publication staging tables for cursors and seals. Reuse the existing read model after promotion.

Stable primary work derives from run, policy, index, project ownership and canonical range IDs. Key a region by path, blob and range within that owner. Use SCIP document, symbol and role-qualified occurrence to establish a local symbol identity. A symbol with conflicting qualified compiler interpretations keeps separate identities until the verifier can establish equivalence. Key a relationship by the checked rule, effective source and endpoint identities, invocation, and execution context. Distinct supported invocations stay distinct. Deduplicate evidence by origin, blob, byte range and role. Reconcile cross-project claims only after each endpoint and its binding context pass the checks for the assignment that owns those bytes. Never publish a cross-project link solely because a matching symbol name, import, route string or table name exists.

## Call stack

### 1. Accept, inventory, and plan

1. **Picker → setup handler → WorkspaceCommands.** Use the approved GitHub App repository and branch picker. Recheck user access, installation authorization and configure permission. Resolve the branch to a full commit and initialize the workspace and analysis job atomically. Persist the tracked target. No repository or branch env setting is required for this flow.
2. **Worker → pinned inventory → policy.** Inventory the complete tracked Git tree with path, mode and blob identities and expose Files at that pin under the existing access rules. Read both policy files from that same revision. Apply `.narysignore` ahead of local compiler staging, index membership and hosted assignment. `projects` filters project roots. Needed non-ignored first-party dependencies outside selected roots stay local as compiler context. Unsupported projects and invalid configurations have explicit dispositions. Follow existing configured/default policy behavior and case matrix.
3. **Project discovery → TypeScript compiler and SCIP.** Discover project configs, references, workspace package boundaries, framework convention entry points, runtime markers, and useful declarations with safe static rules. Tooling must not run target code, install or execute target scripts, or map dependency internals. Record TypeScript import resolution and SCIP postings separately. For example, a SCIP posting supplies a symbol, coordinate and definition/reference role. A compiler link says which first-party declaration or module the actual import resolves to. Neither establishes that the router dispatches the request, an invocation is runtime-reachable, or a job can claim a row.
4. **Paged ownership → first semantic pass.** Walk every eligible path in deterministic order. Assign each region to one project based on real membership, preferring the most specific owning project with stable config-path tie-breaking. Keep overlapping compiler contexts as context. Group related regions around declarations, effects and entry points using both index sources. Also plan disconnected files, non-entry regions, and supported source omitted by compiler membership where eligible. Record missing index support separately. Choose syntax boundaries where possible. Split oversized bodies at valid UTF-8 range boundaries, preserve original offsets, and provide anchored supporting ranges as needed. Empty eligible files can receive a deterministic empty disposition. Compare input membership against the tracked tree before sealing discovery. Workers may process ready assignments while later ownership pages are discovered. Keyset paging and bounded project processing keep the working set local to the active project and tick.
5. **Selection → hosted assignments.** Gather bounded pinned representative evidence for the project's supported runtime surfaces. Ask the versioned skill for applicable modules and bridges, then independently accept the catalog version, closure, bindings, and evidence. Reuse the accepted selection for compatible batches of that project. The key includes authorization boundary, workspace/repository/commit, policy, actual project/config, inventory, index, runtime capability digest, catalog, skill and protocol versions. A new capability or contradictory strong evidence blocks only affected work and leads to a targeted selection using the changed surface. Preserve earlier evidence; recheck dependent facts if the selected rules change. A new pin, policy, authority, index, skill or catalog cannot silently reuse the old approval. Store proof locally. Host later receives a certificate and the trusted applicable descriptors and files, without previous selection source outside its own assignment.
6. **Range bundle → extract → verify.** Each batch gets owned ranges plus the smallest eligible context needed to interpret them. Ask for components, entry points, responsibilities, behavior and real bindings, and exact dispositions for covered units. Require actual checked records before changing a range to examined. Independently validate the response and pinned supporting bytes. Local rules check effective flows and value bindings. The model may emit a grouped list of unresolved obligations. A result can contribute verified claims and still leave a continuation pending. There is one batched semantic pass over primary work, with targeted continuation or binding work as needed. No independent full workflow pass.

### 2. Bound work without dropping source

| Current bound or behavior | Replacement and rationale |
| --- | --- |
| 72 paths and 400,000 source bytes, with a large whole-file skip | Use a per-turn budget accounting for encoding, trusted input, source ranges, tool time and expected output. Keep conservative adapter caps until verified against installed SDK and official endpoint limits. Split source into additional assignments before upload. Preserve a deterministic next key for every tail. Bound active projects and page size. |
| 128 MiB buffered Git read and SCIP runner's 1 MiB per-file posting threshold | Stream Git blobs and artifacts through bounded buffers. Page SCIP metadata and compiler membership after staging. Keep the existing isolated project runner for the compilation working set. Record any remaining SCIP file, project, parser or resource limit as an index-specific reason with affected paths. Continue authorized semantic range work for eligible source with unavailable index context. A missing posting cannot certify that the source was semantically checked. |
| Ranked candidate windows, with an extra model job when a page fills | Page all index candidates locally by stable project, symbol and occurrence keys. Attach the relevant current window to the owning work. Only unresolved eligible facts requiring model investigation create work. A result that cannot fit continues from explicit unchecked keys. |
| Tool, output, or artifact cap including the current 256,000-byte download guard | Retain strict transport and schema limits per artifact page. Include an explicit continuation or unexamined set. Split an oversized or missing page into smaller checked input obligations and retry within the work budget. Treat malformed transport and repeated no-progress results as bounded failures with precise disposition. Keep a cursor when an artifact contains more than the verification tick can process. Do not equate return of a page with completion of the assignment. |
| 26 lines or 4,500 characters as evidence acceptance | Remove the blanket caps. Validate a claimed range against its authorized manifest, blob, exact pinned bytes, validated coordinates, role and semantic correspondence. A valid long span may be verified in streaming chunks or linked to multiple checked spans if assembled coverage proves every required part. A span over unsigned/unassigned bytes is not proven. The local verifier may request a narrowly scoped continuation for missing authorized proof. Clip the visible preview separately and preserve exact source navigation. |
| One transitive import-closure follow-up per file | Save work only for an unexamined eligible unit or a well-defined missing proof. Key a need by its stable binding, call occurrence, context, role and candidate evidence identity. Coalesce pending overlapping source ranges within the same authorization boundary. Retain all independent occurrence keys even when they share one range. A checked range can supply context again without being scheduled for primary semantic examination again. A repeated candidate merges into the existing row. New work requires new uncovered source, a new proof role, or changed admissible evidence. |
| 15-minute investigation deadline, 110-second worker tick and 120-second lease | Keep the initial 110-second tick under the 120-second lease and keep 20 seconds as the initial per-request timeout. Checkpoint before ending a tick. The old 15-minute limit can seed the hosted turn observation window. It does not time the whole investigation, project, staging, or coverage tail. Bound provisioning and retries separately, with persisted attempt budgets, deadlines and next checks. An operational limit that prevents further work produces a terminal, path-specific gap only when it applies and is exhausted. A full normal turn, bundle or page leaves its tail pending. |

Use the same pending ledger for primary regions, unconsumed output, and unresolved evidence that can still be checked. Persist discovered entry points and relevant candidate bindings with a disposition. Derive named workflows from the canonical graph; record their verified/unresolved boundaries without scheduling a full separate workflow analysis. Prioritize eligible primary work while compatible selection and follow-up work advances fairly. Roots or aliases that appear twice in the index do not receive duplicate primary owners or duplicate project slots.

### 3. Prove the bindings and scope hosted reuse

| Acceptance proof | Supply and independently check |
| --- | --- |
| **Setup through browser, API, SQLite and worker** | Check the actual browser POST construction, matching effective route and identity parameters. Follow request services through GitHub resolution of the accepted commit to the actual live SQLite transaction and the queued row. Check that the worker claims that same workspace/revision/run identity and honors the row's eligibility and claim guards. Reject same path in another application, unrelated databases, impossible guards, wrong clock or wrong pin. |
| **POST setup configure permission** | Check actual session read and placement in request-service wiring, the handler's call to the bound `WorkspaceCommands.configure` receiver with the same workspace/repository/session, and the reached `WorkspaceAccess.authorize` invocation with the literal `configure` permission. Check the maintainer guard and that denial prevents the setup write. Use the approved auth/backend assessment, resolved request identity binding and authorization gate terms and their source roles. Reject a read permission, nearby guard, different instance or use after the write. A GET protected-read proof cannot satisfy this obligation. [Approved auth/backend relationships](../ontology/auth_backend_bridge/relationships.md) |
| **GitHub sign-in to protected read** | Check user initiation, provider and route wiring, SQLite session configuration, actual session read, workspace and repository access gates, and the read that depends on them. Keep user OAuth separate from the worker credential. Reject unrelated sessions, repository arguments or alternate gates. |
| **GitHub App to pinned inventory** | Check installation identity and repository binding, token value flow to the pinned reader, the accepted SHA reaching the tree read, and the resulting path/blob inventory used by the index. A checkout of the current branch head or unrelated token cannot supply proof. |
| **Managed extraction to sealed first map** | Check worker composition and configured model/provider call, the expected turn's artifact read, local verification and composition, and the committed graph generation and guarded SQLite pointer change. The semantic graph describes the supported application behavior at the source pin. Separately retain actual hosted run evidence to prove live acceptance. |

For a shared binding spanning batches, plan indexed entry, call, declaration, configuration and effect ranges against the same immutable identities. Reuse accepted endpoint facts and add only missing decisive context. If both sides fit safely within one assignment, stage those ranges together. For different hosted projects, stage each side in its own assignment and join only locally with proof of the same effective binding. Context outside hosted scope may support local compiler resolution, subject to SPEC-033–034. No context outside a submitted assignment may count as hosted examination or substitute for required authorized semantic source. Record unsupported DSL, dynamic resolution or ambiguous bindings as unresolved when the evidence cannot establish them.

**Use local scoped range reads for this cut.** Reuse the local pinned Git object and immutable verified input artifacts under run/policy/authority identity. Stage only the exact assignment in the hosted environment. Reuse verified upload acknowledgments for the same attempt and provably same environment generation. Pack trusted skill/catalog inputs once locally per digest. Within hosted execution, reuse only identical effective source access under the same run, project, manifest, authority, catalog and protocol. Require an idle session, exact environment generation, and root-turn-scoped result correlation. Default to fresh environments for different assignments. A later turn cannot inherit an earlier assignment's readable source. If the hosted API cannot establish confinement and exact generation, use the staged-range path already specified and count the re-upload. Do not rely on equal file size to prove bytes. Use no repository credentials, writable repository, target-code execution, or outbound source retrieval in the hosted environment. [ADR-0022](../adr/adr-0022-managed-codex-extraction.md) · [ADR-0023](../adr/adr-0023-repository-index-and-semantic-extraction.md) · [Agents environment files](https://developers.openai.com/api/docs/guides/agents-api/environments/files)

### 4. Recover exact work and then publish

Every durable worker transition guards on the run, workspace version, accepted SHA, authority, expected state, lease token and unexpired fence. Use unique work and result keys in SQLite. Save external intent before making the request. Bound in-flight work to the lease budget. An external response can arrive after the local lease expires; the old worker cannot advance state. The new lease reconciles the recorded intent. The service and SQLite cannot commit atomically together.

| Interruption boundary | Stored record and recovery |
| --- | --- |
| Inventory, policy, index or plan page before/after commit | Save immutable artifacts first, then rows plus next key transactionally. An orphan is not visible. On replay use exact revision, policy and index identities and resume at the last committed page. Insert ownership and work by stable keys. Conflicting immutable content fails the relevant stage. |
| Selection or local source preparation before/after commit | Save and independently check the selection under its project and applicability key. Preserve accepted results across process and session replacement. Resume any unfinished selection. Reconcile the prepared manifest with the work row before upload. Reuse blob, digest and previously verified pinned ranges locally. |
| Session reservation before response or before recording the ID | Journal a prepared attempt and stable reservation metadata first. A prepared intent that has not entered dispatch can send. Once dispatch may have occurred, list/retrieve and match the exact attempt and expected capabilities before creating again. Adopt one matching eligible session. If the service confirms no session was created, the prepared work can create one. One empty listing or multiple conflicting matches cannot prove the outcome of an ambiguous send. Bound reconciliation and record an actionable blocked outcome if unresolved. Never treat metadata search as documented create idempotency. |
| Upload before or after acknowledgment checkpoint | Journal environment and immutable input manifest. Save each exact acknowledgment or a bounded ack page as it arrives. Reuse supported acknowledgments on the same live generation. If the accepted file cannot be verified after a lost response, verify the exact bytes with supported provider reads where possible. Otherwise reissue only if conflict-free and semantics are documented, or use a clean replacement environment. Never infer equivalence from path and size. Recheck exact current GitHub App authorization before uploading and before submission. |
| OpenAI accepts input before SQLite saves its turn | Persist the immutable request, accepted target session, explicit replay key and exact input bytes before send. Recover linked input and root turn from provider receipts/history. Within the verified replay window, send the same message with the same key and session if necessary. Accept the existing result when the identities match. If receipts cannot disambiguate, or the replay window has expired, block that attempt without a blind new send. A known terminal attempt may receive a new bounded attempt with a new identity for the same work. |
| Session, container or turn fails | On a terminal provider state, stop polling that attempt immediately. A files API 409 calls for checking session/environment status. A genuinely provisioning container can wait briefly. A failed container becomes eligible for replacement or persistently blocked, with no unnecessary uploads. Reuse the current 5-second exponential backoff up to 5 minutes for transient transport and rate limiting. Add bounded jitter and respect a longer `Retry-After`. Apply each attempt's persisted retry deadline to this schedule. Treat an org usage or billing block as a persisted destination block with a reason and a separately scheduled status check before new sends are possible. Healthy local planning and unaffected work continue. Transport and provider retries do not reset the work ledger. |
| Download, verification or continuation before/after commit | Confirm request, repository, SHA, assignment, attempt, profile, session, linked root turn and artifact identity before admitting anything. An altered envelope fails the artifact. For a valid envelope, an unusable in-assignment span fails only its dependent claims or selection decisions. Recompute dependency closure before accepting a surviving profile. Preserve original restricted artifacts and independently checked pages. On replay, the exact page and result keys either commit once or already exist. Persist follow-ups and progress in the same transaction. A terminal evidence mismatch cannot be retried as a transport timeout. |
| Composition, page staging or publication before/after commit | Reconcile checked facts and coverage with ordered keyset passes. Build one canonical node per proven identity, occurrence edges and their evidence, then group endpoints and graph projection pages with a private generation cursor. Validate both endpoint tiers and that any cleared gap has matching checked proof. Serialize and hash deterministically in pages or a streamed canonical artifact. Do not rebuild the whole graph for each page. Once discovery and initial work are sealed, atomically promote the generation, coverage and first-map pointer if the expected workspace and current pointer still match. Replay returns the existing result. Stale or wrong-pin writers cannot advance it. |
| Migration, cancellation, or partial result | Keep historical published projections and pinned evidence. Hold unfinished incompatible runs at their original pin with their prior receipts, including the cancelled `0c4ec00` run. No automatic replay, unhold or migration of their provider sends. An authorized same-pin restart creates a new version 2 plan under the existing operational procedure. Keep recoverable initial work pending. After the applicable automatic recovery path reaches a terminal outcome, record exact phase, reason, paths and bindings. An exhausted initial outcome can have later owner/manual recovery under #13. Publish once if checked findings exist and all planned initial work has an outcome. Use the existing unavailable state for zero admitted findings. |

The installed OpenAI TypeScript SDK is `openai@7.65.0` at the design head. Its sessions event types document a replay window of 24 hours and the same-key request behavior. The official Sessions guide says to reuse the same idempotency key, session and message. It distinguishes starting a turn in an idle session from steering an active turn. Recover the exact root turn from the matching operation, never from the newest turn alone. Verify event pagination, operation correlation, expiry behavior and environment identity in implementation before enabling a reuse path. Session spending controls and organization billing are separate. The guarantee here is one admitted graph effect, not exactly one provider execution or charge under a lost receipt. [Agents sessions and idempotency](https://developers.openai.com/api/docs/guides/agents-api/sessions) · [Manage sessions](https://developers.openai.com/api/docs/guides/agents-api/sessions/manage)

```mermaid
sequenceDiagram
    participant W as Worker
    participant D as SQLite
    participant A as Agents API
    W->>D: Save exact submission intent under lease
    W->>A: Send the sealed request with its stable key
    A--xW: Acceptance response is lost
    W->>D: After restart, acquire lease and read intent
    W->>A: Reconcile exact event and turn
    A-->>W: Return matching turn receipt and result
    W->>D: Commit checked facts, gaps and next work
    Note over W,D: Promote one sealed graph after the initial plan has outcomes
```

## Test plan

Use public worker and repository ports with the existing service recorder and isolated SQLite. Use fixed provider observations and a deterministic clock where timing or retry behavior is under test. Exercise the normal app for view behavior. Compare the old and new implementations with the same fixture pins, case, and provider observations where their protocols permit. Keep local conformance, live acceptance, and the historical comparison separate.

### Recorder and verification assertions

| Case | Observable pass condition | Trace |
| --- | --- | --- |
| `owns and pages all eligible source` | On a non-Narys TypeScript monorepo, include two HTTP workflows with overlapping neighborhoods, a second eligible workspace package, a disconnected module, an ignored app and dependency, unsupported config, a tooling file outside compiler membership, and a tracked source file larger than the turn allowance. Include a distinct verifiable declaration/use beyond the first oversized range. Match every eligible byte range once to a primary owner, account for empty files, and reconcile 100% of planned work to an exact final disposition. Match Files to the full Git tree. Assert zero ignored inputs in compiler staging, index membership and hosted source. Assert that out-of-policy compiler support stays local. | CONF-021–024, CONF-025, PROP-001 |
| `reuses selection and merges overlapping proof work` | Force at least three eligible unresolved binding leads in different primary batches to need the same unexamined target range. Preserve each occurrence and its separate proof. The same submitted or replayed lead schedules no more work. Require one accepted selection for a compatible project, and exactly one coalesced follow-up when the fixture's three obligations fit one assignment. Introduce a new runtime capability, then a different index and policy. Require targeted reselection for the affected surface and rejection of stale profile certificates. Session replacement preserves accepted selection and facts. | CONF-025, SPEC-026, SPEC-037–039, PROP-001–002 |
| `preserves the tail of every input and output page` | Force byte, tool and output limits independently, place important evidence beyond two candidate pages, and restart after writing each cursor. Check exact owned/pending regions, positive proof at the tail, and no arithmetic or UTF-8 omission. With a permanent read failure on one range, verify an exact terminal gap and healthy work on both sides. A full normal bundle or turn remains pending and holds publication. Accept the control spans of 27 and 55 lines and a valid span above 4,500 characters when exact support passes. In a valid mixed artifact, corrupt one in-assignment span. Only its dependent claims fail, with no silent shortening. Wrong scope, pin, turn, blob bytes, authorization or evidence role cannot admit the affected result. | CONF-024–026, PROP-001–002 |
| `reconciles interruptions and provider failure` | Interrupt before and after each persisted boundary in the recovery table. Exercise a lost session-create response, upload acknowledgment, accepted input response, artifact response and SQLite commit acknowledgment. Check same-key/turn recovery, expiry outside the documented window, disabled access, stale worker, expired container and terminal 409, organization usage/billing failure, retryable 429/network, a wrong-turn artifact, and a replayed verified result. An already-terminal container exits on its first conclusive state observation, without waiting out a polling deadline. A billing block permits no new sends into that destination while blocked. Recovery preserves verified work, makes no duplicate publication, and has zero duplicate acknowledgments for reuse-proven exact uploads. Distinguish the intentionally ambiguous outcome from a confirmed failed attempt. | CONF-011, CONF-018, CONF-025, PROP-001–003 |
| `recovers all 66 projects and one sealed graph` | Force the 64-active-scope boundary with 66 eligible projects. After restarting at multiple checkpoints, observe 66 unique project identities and one terminal initial outcome each. Check the original turn once, the two waiting projects progress, and no more than 64 active projects at any observation. Reconcile cross-assignment evidence locally. Check one canonical shared node, distinct invocation edges, valid group/detail endpoints and distinct pinned proof. Interrupt staging and promotion. Expect no early map, one sealed publication, and preservation of a newer pointer. Repeat with one terminal gap and then zero admitted findings. | AC-07–10, CONF-025, PROP-002–003 |
| `checks all four pinned workflows and the POST configure gate` | Run existing positive recorder cases and the corresponding counterexamples. Keep the historical `47b43af` replay as a separate regression. On a working fixture for the canonical live checklist, require the full checked chain for all four workflows and the independent POST auth handoff before claiming recorder success. Exercise the wrong receiver, effective route, session, argument flow, role, access timing, database and work ID, token, accepted SHA, output turn and generation. A callable function or static import cannot fill in the missing causal step. | CONF-025–026, SPEC-026, PROP-001–003 |
| `reads only the authorized pinned graph and preserves canvas state` | Use `ManagedFirstMap.stories.tsx`, `ManagedRepositoryWorkspace.stories.tsx` and `NarysRepositoryExtraction.stories.tsx` in the active Storybook package. Compare the same interactions in the running candidate. Expand from the Code map and canvas, open a collapsed edge's verified detail, inspect both excerpts, and exercise pan, zoom, keyboard focus, partial and unavailable states. Guard Files, disclosed coverage and exact source evidence against wrong publication, revision and workspace. | CONF-024, CONF-026, UX-011/012, PROP-001 |

### Comparative acceptance thresholds

Record repository, pin, profile and tool versions, effective turn budgets, injected faults, and equivalent observation windows. Measure the path/range denominator from pinned policy before comparing outputs. Record owned, submitted and examined ranges and bytes separately. Compare the full eligible region set, repeated primary ranges, additional supporting reads, follow-ups by cause, actual model turns and sessions by phase and outcome, re-uploaded source/trusted bytes, retries by cause, actual provider usage where reported, and elapsed time to first sealed publication. Keep failed, cancelled and unpublished runs in the report. Compare cancellations at the same completed-work boundary when possible. Mark cost or time unavailable when either side lacks comparable measurements.

- **Coverage and fidelity.** All eligible regions receive one primary owner and one accountable disposition. No primary range disappears at a normal cap. All required positive proof and previous adverse controls hold, with zero unauthorized disclosure, false verified edges in negative fixtures, stale effects or duplicate publication.
- **Duplication.** Zero repeated primary examinations of an independently checked range for the same pin and proof scope absent explicit invalidation. In a fault-free fixture with unchanged capabilities, one accepted selection per selected profile and one extraction turn per packed assignment. The declared overlapping requests coalesce into one follow-up when under budget, even with repeated candidate and result delivery. Count ordinary supporting reads separately and check that acknowledged files in the same proven environment are skipped. A required replacement environment can incur measured re-uploads.
- **Work and cost.** On the same overlap fixture with equal eligible work, require fewer import-derived tasks and redundant selection turns than the comparison design and verify that no single use of a limit strands healthy work. Report the other measurements separately, including the cost and time of completing work that the old design skipped. The cancelled manual run cannot supply a valid full-run cost or publication-time baseline. A million-line live benchmark is outside this scope.

### Formal properties and failing witnesses

Extend the exact-candidate commands, manifests and code digests after repair. Run each failing witness independently, require the intended failure, restore the original candidate, and record its passing check. Retain every existing invariant and prior evidence.

| Property | New check and failing witness |
| --- | --- |
| PROP-001 | Prove range, scope, revision, authorization, accepted profile and occurrence correspondence across storage, hosting, join and inspector paths. In separate witnesses remove the scope/profile binding or allow a cross-project import alone to authorize the target. Verify that unauthorized, wrong-pin or false binding evidence triggers the guard. Preserve the owner-run revocation gate. |
| PROP-002 | Prove atomic setup/inventory and the new transactional work ledger, cursor, sealed graph pages, and promotion. Drop a pending continuation or clear a gap without checked evidence. The test detects lost work or early promotion. Tear the publication transaction after staging and assert that readers still see the previous state. |
| PROP-003 | Prove pointer continuity and at-most-one graph effect through replay and lease replacement. Remove the stale lease or expected-pointer fence and verify the stale/newer-pointer witness fails. Keep existing map carry-forward and merge-continuity checks. |

### Exact text for the subsequent issue amendment

Replace the repository-investigation paragraph and special scheduling instructions under **What to build** with the following. Preserve the configured policy cases, owner-run revocation, issue #11 prerequisite, parent #10, and the #13 and #14 boundaries.

> Build the first verified repository map from the complete eligible first-party source at the accepted Git commit. Use pinned policy and TypeScript SCIP and compiler evidence to assign all eligible source regions to one batched semantic pass. Reuse an independently checked ontology profile across compatible assignments. Persist unfinished source and missing proof, coalesce overlapping binding work, and resume after worker and hosted failure without redoing checked work. Verify semantic claims against exact pinned evidence. Publish one sealed, expandable graph after the initial plan has outcomes. Report explicit scoped gaps or unavailability under the existing rules. Use the approved repository-wide mapping design as the implementation reference.

Replace the corresponding AC lines with these versions. Keep AC-01–06 and AC-08 and the existing verification and live gates. Extend AC-08 verification references to the new PROP-001–003 witnesses above.

> **AC-07 · 66-project recovery.** Run the recorder against the isolated SQLite worker with 66 eligible projects and the 64-active-scope limit. Interrupt after discovery/plan writes, upload acknowledgment and accepted submission before saving the turn. Verify a unique identity and one initial outcome for each project, recovery of the original turn, one first-map publication after the final outcome, and no lost or duplicate work.
>
> **AC-09 · CONF-024.** Account for eligible pinned source, compiler membership, policy exclusions, pending or terminally unexamined ranges, and examined unresolved bindings. Record phase, reason and affected paths or authorized range groups. Force a full bundle and turn without losing eligible tail work. Keep complete pinned Files and reject wrong-pin and unauthorized reads.
>
> **AC-10 · CONF-025.** Run the non-Narys TypeScript fixture through the normal worker, SQLite and managed service recorder. Verify unique primary ownership, paged discovery, compatible selection reuse, deduplication of shared proof work, first-party cross-project joins under their own assignments, and scoped coverage across bundle and turn boundaries, including a large source file. Verify exact authorized evidence, wrong-scope, wrong-turn and wrong-commit rejection, recovery across local and hosted failure, one graph effect after replay, partial and unavailable outcomes, and one sealed composed publication. Verify all corresponding PROP-001–003 checks and failing witnesses.
>
> **AC-11 · CONF-026.** Run unattended normal GitHub onboarding with actual GPT-6 Luna through the configured managed service using the canonical CONF-026 config-only Narys fixture. Use a child of `d97c1c0e46634dc8ca5f211747c62a37edd71da2` whose only change is the root `narys.toml` with `projects = ["apps/narys"]` and a trailing newline. Verify tree `2fd2931a8a343180802117bf32039d26e932fa3f`, the pinned root Storybook ignore rule, the actual GitHub commit SHA and the separate app/worker candidate before the run. Verify complete pinned Files including Storybook and zero Storybook source in compiler staging, indexes and hosted work. Inspect one sealed live graph with expandable Browser, Web server, Worker, SQLite, GitHub, and the configured model-provider integration. Follow all four workflows in the canonical CONF-026 checklist. Separately prove the POST setup configure-permission binding and its guard before the queued write. Verify pinned excerpts on both sides of each decisive handoff, reconciled truthful coverage, synchronized Code map and canvas expansion, and unchanged pan and zoom. Compare depth and interaction with the Full Repository Storybook. Retain the canonical live evidence and record any missing handoff as a failure even if partial publication was permitted. Recorder results alone cannot satisfy this check.

### Live fixture preflight after separate authorization

Use the [canonical CONF-026 checklist and evidence table](../../SPEC.md#conf-026--live-map-of-the-eligible-narys-app). The proposed source is the recipe and tree above. Resolve and record its actual hosted Git SHA before using it. Neither the old `47b43af` pin in GitHub AC-11 nor the cancelled manual `0c4ec00` pin supplies that evidence. Verify the four workflows and the separate configure-permission proof in Git before running. Record authorized repository/branch and installation, candidate and base, SQLite isolation, Luna configuration, fixture policies, and restricted capture of per-assignment input manifests, original proposals, rejected and admitted evidence, resulting graph and coverage. Live acceptance requires the actual graph under normal onboarding. Keep manual App revocation open and separate.

## Least confident decisions

1. **Approve the version 2 local design.** The material delta from `93586e0dd485` is region-based manifests and claim-specific evidence disposition, reusable verified selection, and a normalized durable work and attempt ledger with a versioned hold for unfinished old runs. It supersedes the older whole-file, per-file follow-up and deadline mechanics. The same GitHub/App authority, semantic support and first-publication rule apply. `SPEC-027` permits a recorded failed initial outcome with later recovery pending. `SPEC-039` leaves queued and running initial work pending. This design continues active automatic recovery or an unresolved external send before sealing. Once a bounded initial attempt is terminal and its precise gap is recorded, later owner recovery can still occur under #13. No change to ADR-0022 or ADR-0023 is required for these choices. Approval is of the exact five-part design and issue-text replacement plan.
2. **Verify hosted reuse before relying on it.** Keep exact-range uploads as the default. The current SDK and official guide establish message replay and separate session/environment state, with limits. They do not establish atomicity with our SQLite receipt or isolation between overlapping sessions. Only enable same-assignment reuse after exact generation, read surface and turn correlation are proven. Without that proof the same design progresses using fresh isolated environments. A broader hosted checkout or reads outside assigned ranges would change the current boundary and is outside this design. If needed, a separate proposal must identify the exact allowed corpus, enforcing authority, recheck and revocation behavior, and the matching amendments to SPEC-016/033/034 and ADR-0022/0023 before any source is sent.
3. **Prove the new POST handoff against the approved catalog.** The pinned application has the runtime steps and the catalog has the auth/backend assessment vocabulary. The current checker lacks that proof recipe. Verify the complete assignment context and independent positive and negative recorder assertions before relying on it. If even a scoped join cannot supply required approved evidence, keep the claim unresolved and return the exact missing role, relation or source access for approval. Changing vocabulary or accepting an unsupported proof is outside this design.
4. **Freeze the conformance pin and operational measurements.** The fixture recipe is approved. A corresponding published commit and verification candidate still need a later preflight. Compare resource use on equivalent evidence. Keep effective bounds for real provider and process limits and document them in the adapter and record, with continuation above every packing limit. Do not promise measured scale, cost or provider recovery where only local design has been checked.

After approval, use the ticket workflow to reconcile existing issue #12 against this exact design. Implementation needs a newly authorized attempt. Use the existing review gates against the exact resulting candidate before accepting a live run or proceeding to #13. No fixture or external state is changed by this draft.
