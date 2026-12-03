# Program design for the #12 repository architecture map

**Draft for approval for PR #16.** Apply [approved SPEC §8 `df5783e5c175`](../../SPEC.md#8-repository-architecture-map-amendment) to candidate `a80fdd173a345b29f1b25233e2504add2d971eb9`, under [baseline `0ce4779a7d9c`](../approvals/managed-extraction-issue-12-baseline.md) and [configured-onboarding ticket `c355c0addb88`](../approvals/managed-extraction-issue-12-configured-onboarding.md#ticket-approval-and-implementation-authorization). This extends the [approved configured-onboarding design](../approvals/managed-extraction-issue-12-design-941c66d346c9.snapshot) with a design and test plan for CONF-024–026. The repository and branch remain pinned for every investigation. Preserve the existing review and source authorization boundaries, the 66-project recovery check, and the pending live GitHub App revocation check. #13 owns manual retry. #14 owns merge processing and cutover. [Approval](../approvals/managed-extraction-issue-12-repository-architecture-map.md) · [Epic](managed-repository-extraction-cutover.md) · [ADR-0022](../adr/adr-0022-managed-codex-extraction.md) · [ADR-0023](../adr/adr-0023-repository-index-and-semantic-extraction.md)

The configured live run at [`47b43af`](https://github.com/matejpalenik/narys/tree/47b43af34620cc2165036e130fea7a762e7ba190) verified one call. The candidate plans one hosted investigation per project, asks for a backend call, and displays a flat scope. Reuse the [approved UX-011 journey](../../EXPERIENCE.md#17-repository-onboarding) and [Full Repository story](../design/prototypes/canvas-storybook/src/NarysRepositoryExtraction.stories.tsx) as the interaction reference. The live graph comes from verified fragments at the accepted revision. Apply the adopted engineering and TypeScript profiles and the existing [design system](../../DESIGN.md#3-local-storybook-preview).

## Files

Application paths below are relative to `apps/narys`. Existing contracts keep their current owners.

| Path | Change |
|---|---|
| `src/feature/architecture/domain/repository-analysis.ts` and `infrastructure/analysis/scip-repository-index.ts` under that feature | Retain path membership per index gap. Seal an index manifest with source-bound seed locators and compiler links. Produce both from the existing isolated compiler pass. |
| `src/feature/architecture/application/extraction-ports.ts`, `repository-analysis.ts`, and `extraction-admission.ts` under that application directory | Extend the existing project checkpoints with child investigation identity, queue advancement, and checked fragment composition. Keep the existing worker and admission entry points. |
| `src/feature/architecture/infrastructure/analysis/extraction-bundle.ts` and new `investigation-plan.ts` in that directory | Build project-local batches from a sealed assignment. Retain the source ceilings, preserve overflow, recheck exact membership, and supply questions and evidence locators per investigation. |
| `src/feature/architecture/infrastructure/analysis/extraction-verifier.ts`, `ontology-evidence-checker.ts`, and new `onboarding-evidence-rules.ts` in that directory | Keep the call verifier. Add bounded TypeScript, routing, SQL and worker checks for the rule families below. Gate candidates on the selected registry and checked evidence. |
| `src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts` | Wire planner, rule checks, and existing stores. The managed adapter continues to reserve, stage, submit, and observe using the existing request and result transport. |
| `src/feature/architecture/domain/observations.ts`, `infrastructure/mappers/workspace-persistence-mapper-sqlite.ts`, `infrastructure/stores/extraction-store-sqlite.ts`, and `infrastructure/adapters/sqlite/schema-sqlite.ts` under that feature | Add checked graph detail and multi-span evidence, with compatible legacy decoding. Persist bounded investigation checkpoints, coverage membership and staged graph pages. Use a single additive migration and generated journal and snapshot under `src/feature/architecture/infrastructure/migrations/sqlite/`. |
| `src/app/api/workspaces/[workspaceId]/view/route.ts`, `src/feature/architecture/view-contract.ts`, and `src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite.ts` | Extend the existing authorized reads with scoped graph pages, coverage members, and checked evidence for a canonical claim. Keep the current query service and Files route. |
| `src/feature/architecture/ui/repository-onboarding-workspace.tsx`, `repository-onboarding.tsx`, `analysis-coverage.tsx`, `repository-first-map.tsx`, `inspector.tsx`, `evidence-panel.tsx`, and `workspace.css` under that UI directory | Use existing components, inspector, and theme. Load graph and coverage pages through the workspace read client. Show approved reasons and all decisive evidence. |
| New `src/feature/architecture/ui/repository-architecture-canvas.tsx` | Use React Flow and app-owned shadcn controls for inline expansion and canonical claim selection. Keep the existing flat `ArchitectureCanvas` path for legacy publications and the separate merge journey. |
| `.agents/skills/extract-semantic-model/SKILL.md` and `references/graph-contract.md` in that skill | Replace the first-call stopping condition with assigned workflow questions and existing rule recipes. Keep the ontology catalog, module versions, and hosted wire schemas. Use the existing task `seedIds`, index artifacts, questions, and fragment coverage. |
| `tests/integration/managed-extraction-protocol.test.ts`, `repository-inventory.test.ts`, `workspace-properties.test.ts`, and `migrations.test.ts` under `tests/integration/`. `tests/unit/repository-extraction-recovery.test.ts`, `tests/browser/managed-repository.spec.ts`, and new `tests/fixtures/repository-workflow.ts` | Extend the existing managed recorder, SQLite and protected read tests, and keyboard and browser journeys. Use a small TypeScript fixture with two workflows in one project. |
| `docs/design/prototypes/canvas-storybook/src/ManagedFirstMap.stories.tsx` | Add a composition using the actual app component, typed group pages, authored test evidence, and coverage variants. Exercise it before wiring the production journey. Compare it with the existing Full Repository reference and the running app. |
| `docs/verification/PROP-001-revision-bound-disclosure.{md,yaml}`, `PROP-002-atomic-publication.{md,yaml}`, and `PROP-003-contiguous-map-advancement.{md,yaml}` under `docs/verification/` | Update correspondence at verification after implementation. Retain approved witnesses and show the new checks fail under the listed mutations. |

## Types and signatures

The existing `ExtractionScope` remains one scheduled project or a coverage-only entry. A project can own several investigations. Reuse the `TaskAttempt`, `ManagedTurn`, staging receipt, and accepted selection, with one active child per project. A child request's `scope.id` is the investigation ID, and `scope.root` remains the authorized project root. Resolve the parent from the stored assignment before checking the request. The index artifact and stored source bundle establish the permitted paths. Use the existing digest validation and source rechecks. Derive action and status values from the existing named sets or add named closed sets where the contract gains a new variant.

```ts
/** Locates one logical investigation in the same project and accepted run after a restart. */
interface InvestigationReference {
  readonly runId: AnalysisRunReference['runId'];
  readonly projectScopeId: string;
  readonly ordinal: number;
  readonly id: TaskAttempt['scopeId'];
}

/** Seals ordered project-owned inputs before hosted work starts. */
interface ProjectInvestigationPlan {
  readonly projectScopeId: string;
  readonly manifest: ArtifactDigest;
  readonly seedInventory: ArtifactDigest;
  readonly eligiblePaths: ArtifactDigest;
}

/** Resumes planning from the first source entry without a recorded disposition. */
interface ProjectInvestigationProgress {
  readonly plan: ProjectInvestigationPlan;
  readonly nextOrdinal: number;
  readonly nextSourceOffset: number;
  readonly active: InvestigationReference | null;
  readonly exhausted: boolean;
}

/** Identifies exact bounded input and distinguishes owned source from repeated context. */
interface InvestigationAssignment {
  readonly reference: InvestigationReference;
  readonly manifest: ArtifactDigest;
  readonly seedIds: readonly string[];
  readonly ownedPaths: readonly string[];
  readonly allowedPaths: readonly string[];
  readonly sourceBundle: ArtifactDigest;
}

/** Distinguishes a new bounded assignment, an existing checkpoint, and a reasoned gap. */
type InvestigationCheckpointChange =
  | { readonly kind: 'assign'; readonly assignment: InvestigationAssignment }
  | { readonly kind: 'advance'; readonly reference: InvestigationReference }
  | { readonly kind: 'recordGap'; readonly paths: readonly string[]; readonly reason: string };

/** Commits one plan advance and its coverage changes under the current workspace and worker fence. */
interface SaveInvestigationCheckpoint {
  readonly lease: ExtractionLease;
  readonly expected: ProjectInvestigationProgress;
  readonly next: ProjectInvestigationProgress;
  readonly change: InvestigationCheckpointChange;
  readonly checkpoint: ExtractionScope;
  readonly nextDueAt: number;
}

/** Carries rule-verified records and their exact source context to composition. */
interface CheckedInvestigationFragment {
  readonly assignment: InvestigationReference;
  readonly source: AnalysisRunReference['source'];
  readonly registry: ArtifactDigest;
  readonly graph: StartingMap;
  readonly coverage: ArtifactDigest;
}

/** Provides a sealed, invisible projection that the first-map commit can expose atomically. */
interface PreparedFirstMapPublication {
  readonly graph: ArtifactDigest;
  readonly coverage: ArtifactDigest;
  readonly admittedFindingCount: number;
  readonly rootScopeId: string | null;
}

/** Reads the children of one display group in one exact publication. */
interface RepositoryComponentPageRequest {
  readonly publicationId: string;
  readonly commit: string;
  readonly scopeId: string;
  readonly cursor?: string;
  readonly signal: AbortSignal;
}

/** Reads the inventory paths accountable to one coverage reason at the accepted commit. */
interface RepositoryCoveragePageRequest {
  readonly commit: string;
  readonly groupId: string;
  readonly cursor?: string;
  readonly signal: AbortSignal;
}

/** Locates one independently checked relationship behind a canvas summary. */
interface RepositoryRelationshipReference {
  readonly claimId: string;
  readonly scopeId: string;
  readonly sourceGroupPath: readonly string[];
  readonly targetGroupPath: readonly string[];
}

/** Supplies checked pages and shared browser-owned expansion state to the first-map canvas. */
interface RepositoryArchitectureCanvasProps {
  readonly pages: readonly WorkspaceMapView[];
  readonly expandedIds: ReadonlySet<string>;
  readonly selectedId: string | null;
  readonly onToggle: (scopeId: string) => void;
  readonly onInspect: (selection: CanvasInspection, origin: HTMLElement) => void;
}
```

Method changes use these named inputs. `ExtractionBundle.prepare` continues to produce a `TaskAttempt` from the sealed child assignment. `ExtractionStore.saveInvestigation(input: SaveInvestigationCheckpoint): boolean` atomically persists the cursor, the assignment advance or gap, the current checkpoint, coverage membership and next due time. `false` means the current fence, expected cursor, or workspace version has changed. `ExtractionAdmission.compose` takes the checked child results for the leased run and returns the composed graph or an unavailable outcome. `ExtractionStore.publish` keeps its role and commits the sealed `PreparedFirstMapPublication` with complete project outcomes. The parent checkpoint stays in `repository_extraction.scopes`. Child records are keyed by `(run_id, project_scope_id, ordinal)`. Reuse the attempt fields for reserve, stage, and submit progress. Each completion writes one terminal receipt with artifact and checked-record digests. Normal replay reads that receipt. The store applies the expected assignment and phase transition before advancing the cursor or setting a terminal state.

`WorkspaceQuerySchema` retains `components` and adds an optional page cursor. It adds `coverage-paths` with `commit`, `groupId`, and optional cursor. Read the bounded path page through the exact authorized inventory, with an existing Files entry ID and display path per member. Coverage groups carry phase, status, reason, and membership count where meaningful. The query service and read adapter retain workspace, role, repository, revision, publication, group or scope, and claim checks. Each cursor belongs to its exact scope or coverage group. An observation can carry ordered role-qualified excerpts in addition to the existing single and target excerpts. The new inspector uses the existing disclosure component and consumes all verified excerpts. Existing published responses stay readable through the legacy decoder and old flat view.

Use the existing graph elements and evidence model with explicit projection scopes, a checked entity identity, context-preserving occurrence identities, and scoped child pages. A display-only group derives from checked members. Give each visible placement one primary parent in an acyclic display tree. Semantic calls and loops retain their graph edges. A page returns its direct children, their group descriptors, and the bounded relationship projection for that scope. A collapsed summary carries the direction, predicate, compatible qualifiers, count, and a checked relationship reference. The reference gives the paths to open and the canonical claim for inspection. Further occurrences remain accessible in the expanded pages.

Store group, node, relationship, and observation rows in a staged indexed read projection keyed by run and graph digest. Index child-page and claim lookups. A new publication stores a compact versioned descriptor and points at the sealed projection through `graphDigest`. Projection rows are readable only after the authorized query resolves their publication. The existing eager payload format remains valid for old publications. Coverage membership uses a bounded query on the run, group and inventory entry index. Keep evidence, authorization state, and publication identity outside browser-owned selection, expansion and camera state.

## Call stack

1. **Pin and index.** `WorkspaceCommands.configure` accepts the authorized branch and stores the exact pin. `RepositoryAnalysis.runDueWork` reads pinned policy, builds Files and passes permitted project inputs to the isolated SCIP path. Extend the sealed index manifest with a versioned discovery artifact per project. Extract package and executable entry declarations, client value use, route registrations, worker entry points, database declarations, and explicit external bindings using the existing compiler and scoped static readers. Keep unresolved links and non-indexed file membership in coverage. A configured sibling or external dependency may supply allowed local compiler context. Every hosted source assignment stays within its eligible project.
2. **Plan and bound.** `RepositoryExtraction.runDueWork` persists one project entry under the existing lease. Give seeds stable identities from checked locators. Walk project-local first-party dependencies from each seed, include the required source on either side of a binding where it fits, and cover remaining eligible paths in deterministic order. Prepare one bounded investigation at a time. Derive its identity from the accepted run, sealed project plan, and ordinal. Save the assignment and cursor advance together before remote work. Each source path has one primary disposition. Activation and binding evidence can recur as context and counts toward the bound on every submission. Keep 72 source paths and 400,000 source bytes per hosted request, including metadata and repeated context. Use the existing evidence-span and tool budgets. Carry overflow to the next assignment. If an individually oversized or unavailable input cannot fit, record the affected path and reason and advance the cursor. Confirm the full source membership has a disposition before the project becomes terminal. Unexamined work stays visible as coverage.
3. **Dispatch and recover.** Retain 64 running project slots and one active investigation per project. A tick advances one due checkpoint. Requeue a project at the end of the eligible rotation after a child ends and more work remains, freeing its slot for another queued project. Keep the 110-second tick and 120-second lease. Start the existing 15-minute deadline on each active investigation and apply the existing retry and backoff rules within that investigation. Before staging or submission, the worker rechecks GitHub App access and the assignment. Save the exact request and idempotency key before reserve. Resume the same authorized session, confirmed uploads, and matching turn after interruption. A lost acknowledgement and repeated result resolve to the original attempt or terminal receipt. A stale write leaves the prior checkpoint visible.
4. **Select and independently admit.** `ExtractionBundle` asks questions for the assigned seeds and current registry candidates at this pin. Selection accepts only existing approved modules evidenced within the investigation context. Extraction emits all supported candidates for those questions and precise gaps for missing support. `ExtractionVerifier` checks assignment, module and artifact identity, span limits, required roles, qualifiers and source correspondence. Use these rule families for #12.

   | Supported detail | Required independent proof |
   |---|---|
   | Browser and web entry | Check the Next.js registered page and route export and resolve the imported client value and directive where relevant. Check the frontend request construction and invocation, its destination and the receiving app's method and effective route using the [frontend–backend bridge](../ontology/frontend_backend_bridge/relationships.md). A same-path route in a different app supplies a negative control. |
   | API to SQLite | Trace the mounted operation through concrete call and dependency wiring to the selected write. For the supported Drizzle SQLite shape, resolve the receiver and table declaration through imports, check the exact mutation and applicable guards, and establish the database binding before admitting a resolved table. Keep a supported write with an unresolved table where the [backend–SQL bridge](../ontology/backend_sql_bridge/relationships.md) permits it. |
   | Stored work to worker | Trace the queued work write and worker claim predicates to the same checked work definition, storage binding, workspace and revision fields. Check the worker entry invokes that acquisition path. Preserve conditional source behavior under the [background work and events rules](../ontology/background_work_and_events/relationships.md). A nearby legacy job insert, same-name table, or unrelated lease is a negative control. |
   | GitHub integration | Verify the provider configuration and wired access call or installation-token client in first-party source, using the [auth](../ontology/auth/relationships.md) and backend evidence rules where applicable. Show the evidenced integration identity and operation. Keep the user sign-in identity separate from the worker credential. |

   Record why a required binding remains unresolved. For an eligible same-project binding that spans batches, use a later bounded investigation with both evidence neighborhoods where they fit. Key the follow-up by its checked binding locators and allowed source. Record it before declaring the project terminal. The same binding and inputs yield one logical follow-up across restarts. If endpoints belong to different project assignments, check each side in its own assignment and join only through an independently checked binding at the pin. The managed skill proposes candidates and carries role-tagged excerpts. The verifier retains the existing rejection behavior for shape, scope and identity failures. Admission requires support for the meaning of the candidate claim as well as a selected module and valid spans.
5. **Compose and commit.** `ExtractionAdmission.compose` reads checked terminal records for the exact run and registry. Map fragment-local IDs to verified canonical identities before grouping. Preserve distinct source occurrences, branch conditions, and all decisive role-evidence links. A conflicting identity or unverifiable cross-boundary join stays unresolved, with independently supported records retained. Derive the group tree and collapsed relationships from admitted data and retain the underlying claim or claims. Stage bounded projection batches before the final SQLite transaction. Seal them by digest and expected plan outcomes. In the final transaction, check run, repository, commit, registry, plan completion, projection seal, active lease, workspace version and empty first-map pointer. Atomically expose the generation and evidence with the completed outcome and pointer. A failed fence or write leaves the previously readable state. With no admitted findings record unavailable. With admitted findings and explicit gaps record partial. Coverage gaps are terminal outcomes when accounted for. Pending work still holds the first publication.
6. **Browse.** `RepositoryFirstMap` opens the root projection using the authorized summary. It owns the expanded IDs, selected canonical claim and scoped request cache for this publication. A canvas or Code map toggle uses the same handler. Load direct child pages into the existing canvas instance, keep node IDs stable, and preserve the current viewport on toggle. Opening a summary edge offers the relevant group path and the actual claim evidence through the existing inspector. Use the underlying source and target IDs once their detail is visible. Use focusable shadcn buttons with an accessible expansion state, and restore inspector focus to the opener. Discard a response whose publication or group no longer matches the request. On access denial clear protected data using the existing workspace access handling.

**Local upgrade boundary.** Preserve read access to existing generations and their source. Keep recorded in-flight attempts at their existing semantics and run isolated migration checks before dispatch. If an unfinished old first-map run would otherwise publish after upgrade, hold that run for an authorized same-pin restart with the new plan. Preserve its recorded receipts and prevent further hosted work under the incompatible plan. Use a clean workspace for new acceptance. The production enablement remains with #14.

## Test plan

| Test | Boundary and fixture | Pass criterion | Traceability |
|---|---|---|---|
| `explains phase-specific gaps at the accepted pin` | Actual protected Files, summary and coverage reads, with a TypeScript fixture and service recorder | Check ignored source, tracked tooling outside the TypeScript config, pending work, an applicable limit, and checked unresolved evidence. Check readable reasons and enumerate affected files. Match the complete Files inventory against Git. Deny a mismatched pin, foreign group or cursor, revoked reader, and direct anonymous request. | CONF-024, CONF-022, PROP-001 |
| `drains a multi-investigation project without losing overflow` | Normal setup and worker, real SQLite, two workflows in one TypeScript Fastify fixture, and hosted recorder | Force multiple child assignments. Compare exact submitted source, blob IDs and ceilings with the sealed plan. Interrupt after staging and after accepted submission before the local save. Reopen SQLite, resume the same identity and replay a result. Verify one logical result per child, no omitted eligible work, and one first map after the final outcome. Keep at most 64 active projects and one active child per project. Re-run the 66-project witness. | CONF-025, CONF-021–023, CONF-011, CONF-018, PROP-002 |
| `joins checked results and preserves distinct occurrences` | Verifier, admission, and published read boundary | Check duplicate shared entity, distinct call occurrences with the same endpoints, wrong turn or pin, same-path other-app route, wrong SQLite binding, and legacy job insert paired with the newer claim path. Expect one shared entity, all distinct verified occurrences, exact supporting spans, and explicit unresolved bindings. A failed child yields partial coverage after the first pass. An all-failed pass preserves available Files. | CONF-025, CONF-017–018, PROP-001–002 |
| `publishes or rolls back the composed generation as one effect` | Real SQLite, restored databases and failing witnesses | Abort the child checkpoint, stage seal, and final completed-state write separately. Reopen and verify no partial publication or lost checkpoint. Cut a fence predicate or allow publication with pending work in an isolated witness and require failure. Give the worker an existing newer pointer and verify it stays selected. Preserve the original migration and 66-project controls. | CONF-025, PROP-002–003 |
| `expands the same publication from the canvas and the code map` | `ManagedFirstMap` story using production components, then browser at matching fixture, theme and viewport | Open Browser and Web server with keyboard and pointer, collapse from the other control, and inspect an underlying edge. Assert unchanged pan and zoom, synchronized controls, stable focus, no duplicate page effects, and correct multi-span evidence. Exercise partial and unavailable states. | CONF-026, UX-011, CONF-013, PROP-001 |
| `onboards pinned narys and follows workspace setup into the worker` | Real GitHub onboarding and managed extraction, Narys source `47b43af34620cc2165036e130fea7a762e7ba190` | Observe expandable Browser, Web server, Worker, SQLite, and GitHub components. Verify the browser-to-API binding, API-to-`repository_analysis_run` write and the worker claim of that stored work. Open decisive pinned excerpts for every handoff and compare with Git. Check Files includes ignored Storybook, hosted assignments exclude it, and gaps remain accurate. Retain run, turn, publication, and browser evidence separately from the authored story. | CONF-026, CONF-022, CONF-011, initial-map portion of epic AC-01 |

Follow REVIEW V0–V4 as applicable. Preserve the deferred operator-owned live revocation case and the other original #12 acceptance. A local recorder checks worker and storage boundaries. The live Narys run checks extraction quality through the app. Keep the historical `03a86bc` rehearsal and previous one-edge evidence attached to their own revisions. The table defines planned tests for the amended candidate.

## Least confident decisions

| Decision | Evidence and consequence | Proposed resolution |
|---|---|---|
| Project capacity versus investigation time | The approved design caps running projects at 64. One capped investigation starved the rest of `apps/narys`. A single project can now need many bounded attempts. | Keep project ownership and the 64-slot ceiling. Apply 15 minutes per active investigation, release its slot between investigations, and retain tick and lease fences. Measure completion and fairness with the existing 66-project fixture plus the new multi-investigation control. This budget allocation is part of the design approval. |
| Rule coverage at the live source pin | The current verifier implements the backend call recipe. The approved ontologies describe the other relationships, while several ontology fixtures use an older setup path. The current pin writes `repository_analysis_run` through Drizzle and claims it through the worker's repository analysis store. | Require checked role evidence and actual source correspondence for each rule family before the live run. Add a wrong-binding control per family. If the canonical rules cannot express a required binding, report the exact conflict and return to the owning contract for a decision. A curated graph or a name match supplies no acceptance evidence. |
| Preserving legacy publications with a larger graph | The current Components query decodes a whole JSON map and filters by one scope. Repeating that per expansion would make larger projects costly to inspect. | Use indexed read pages staged under the run and graph digest. Publish the descriptor only after the seal and existing atomic checks. Keep the legacy payload reader for old maps. Verify migration, replay, and denial cases before enabling the new view. Large-repository throughput remains unmeasured. |
| Initial graph timing | A completed investigation can produce a useful edge before the rest of the plan has outcomes. | Preserve SPEC-027 and SPEC-039. Publish after all planned investigations have an outcome, with a partial map when gaps remain. Keep the exact path and reason in coverage. |

**Approval pending.** Review the exact draft before amending the #12 ticket. The implementation and hosted acceptance remain separate authorized steps.
