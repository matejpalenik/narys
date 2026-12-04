# Issue #12 single-session mapping and canvas repair

**Draft for approval.** Issue #12 and draft PR #16. Local base is `feat/managed-extraction-first-map` at `56c24d1fa0f256e3e12cb16d2977544f2a4b5584` plus the uncommitted single-session implementation. The path-sorted manifest for `apps/narys/src`, `apps/narys/tests`, `apps/narys/.env.example`, `turbo.json`, and `SPEC.md` is `b051cf437b78b6b96a564a0adaabb0705a42c9489b7f064cfe613582a7599c05`. [Baseline `0ce4779a7d9c`](../approvals/managed-extraction-issue-12-baseline.md) · [Experiment `121aaea3180d`](../approvals/managed-extraction-issue-12-single-session-121aaea3180d.snapshot) · [Prior design `f47e2cea0385`](../approvals/managed-extraction-issue-12-design-f47e2cea0385.snapshot) · [Ticket `cd3450be4d5d`](../approvals/managed-extraction-issue-12-ticket-cd3450be4d5d.snapshot) · [CONF-026 `fc4a25a30617`](../approvals/managed-extraction-issue-12-conf-026-fc4a25a30617.snapshot)

Reuse [SPEC §§7–9](../../SPEC.md#7-configured-onboarding-scope-amendment), [ADR-0022](../adr/adr-0022-managed-codex-extraction.md), [ADR-0023](../adr/adr-0023-repository-index-and-semantic-extraction.md), [UX-011](../../EXPERIENCE.md#17-repository-onboarding), and the [canvas foundation](../../DESIGN.md#3-local-storybook-preview). The repair applies to the opt-in single-session mode. Compatible legacy runs retain their recorded mode. Manual retry belongs to #13. Merge processing belongs to #14. Implementation needs a new supervised authorization after design and ticket approval.

### Observed local baseline

Read-only replay used run `47f1415b-969e-4b30-9282-0163e6572b34` from `apps/narys/.data/narys.sqlite` and the saved repository artifacts. It substituted local Git blob reads from the recorded inventory at `0c4ec008b730e607aa58bcb43212d422bc569111` for the worker's GitHub reads and ran the existing verifier. Remote session recovery and authorization are covered by separate controls. Artifact digests identify the originals in the worker-local store.

| Mapping turn | Saved output SHA-256 prefix | Claims proposed | Evidence spans checked | Verified relationships | Paths still unexamined |
| --- | --- | ---: | ---: | ---: | ---: |
| Initial | `3f975286cf5f` | 22 | 114 | 9 | 132 |
| Continuation 1 | `657260467593` | 27 | 124 | 9 | 123 |
| Continuation 2 | `b493affb3fad` | 27 | 125 | 9 | 120 |
| Continuation 3 | `fd22b34e122d` | 27 | 125 | 9 | 120 |

All four replays matched checked record digest `0655f5598d82cc2eefceae22bc8f5b7e002fecfce99ab538c6f6445eb5cc74a6`. Each turn received the same 14 onboarding hints. Of the five new claims, four used event predicates without a corresponding admission rule. The fifth used **is attempt of** for a merge-scan lease. The implemented rule could prove the initial-analysis queue claim and required its evidence.

The verifier already found the pinned inventory, sealed publication, and managed provider proofs. A diagnostic copy linked the original checked spans to the source nodes with the roles `inventory-invocation`, `admitted-output`, and `managed-invocation`. The unchanged verifier admitted **Inventories**, **Publishes**, and **Connects to**, for 12 relationships on that copy. The local run recorded 51 checked paths and 159 gaps, including 120 unexamined files. Its completed extraction row has a null legacy scope field. The signed-in app displayed **Map available** because its summary evaluated the empty legacy list. The local diagnostic pin and the older Storybook reference describe different revisions. [Previous local verification](../verification/managed-extraction-issue-12-architecture-map.md#opt-in-single-session-onboarding) · [Full Repository reference](http://127.0.0.1:6006/?path=/story/narys-architecture-canvas-ontology-guided-extraction-narys--full-repository)

## Files

Paths under the application are relative to `apps/narys/`. The repair reuses the existing job, lease, source, artifact, projection, and workspace reader boundaries.

| File | Proposed change and responsibility |
| --- | --- |
| `src/feature/architecture/application/extraction-ports.ts`, `repository-analysis.ts`, `extraction-admission.ts` in the same directory | Own the single-session work context, accepted claim summaries, typed admission decisions, and the next-turn decision. Save one receipt per chosen result. Keep the existing final composition entry points. |
| `src/feature/architecture/infrastructure/analysis/extraction-bundle.ts`, `extraction-verifier.ts`, `onboarding-claim-rules.ts`, `ontology-evidence-checker.ts`, `onboarding-workflow-evidence.ts` in the same directory | Prepare a bound work-context artifact and project-filtered proof hints. Check spans, endpoint roles, component identities and event bindings. The rule catalogue owns the evidence roles exposed to the skill. |
| `src/feature/architecture/infrastructure/stores/extraction-store-sqlite.ts`, `mapping-composition-sqlite.ts` in the same directory | Use existing project checkpoint, work, investigation receipt, range and fact tables. Persist context and progress atomically with the outcome. Use existing paged composition, stable group endpoints and sealed promotion. Keep the accepted context index local until its page is authorized for the project session. |
| `src/feature/architecture/infrastructure/inference/managed-codex-adapter.ts` | Reuse the current session, staging journal, current authorization and exact turn correlation. Journal bounded in-flight source file intents before sending. Stage the new trusted work metadata alongside the sealed source snapshot. |
| `.agents/skills/extract-semantic-model/SKILL.md`, `.agents/skills/extract-semantic-model/references/{runtime-integration,graph-contract}.md`, `.agents/skills/extract-semantic-model/assets/schemas/task-request.schema.json` at repository root | Describe the initial component inventory, delta turns, exact endpoint roles and the optional work-context reference. Continue to accept the original fragment envelope. Leave ontology module files and IRIs as approved. |
| `src/feature/architecture/domain/observations.ts`, `src/feature/architecture/view-contract.ts`, `src/feature/architecture/infrastructure/mappers/workspace-persistence-mapper-sqlite.ts` | Store optional checked component presentation fields alongside existing element kinds. Carry those fields through storage and the view parser. Define a revision- and publication-bound Code map search read. Old graph pages continue to decode. |
| `src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite.ts`, `src/app/api/workspaces/[workspaceId]/view/route.ts`, `src/feature/architecture/ui/workspace-view-client.ts`, `repository-onboarding-workspace.tsx` in the UI directory | Read summary and partial coverage from the current sealed run ledger. Provide bounded Code map search through the existing private view route and read service. Preserve empty and denied states, cache control and the revision shown in the workspace. |
| `src/feature/architecture/ui/repository-first-map.tsx`, `repository-architecture-canvas.tsx`, `repository-onboarding.css`, `analysis-coverage.tsx` in the same directory | Own the shared runtime canvas, component directory, focus state and styles. Reuse the shadcn primitives and the existing inspector and viewport controls. Keep the picker, Files and workspace actions in the app shell. |
| `docs/design/prototypes/canvas-storybook/src/ManagedFirstMap.stories.tsx` | Extend the existing story that imports `RepositoryFirstMap`, app tokens and styles. Use the same typed checked fixture as the browser test. Keep `NarysRepositoryExtraction.stories.tsx` and its Full Repository fixture as the reviewed visual and interaction reference. |
| `tests/fixtures/first-map.ts`, `tests/browser/{workspace-fixture,managed-repository.spec}.ts`, `tests/unit/{managed-codex-adapter,ontology-evidence-checker}.test.ts`, `tests/integration/{managed-extraction-protocol,onboarding-source-evidence,pinned-onboarding-handoffs,mapping-range-coverage,repository-inventory,legacy-extraction-upgrade,workspace-properties}.test.ts` | Reuse recorder and browser harnesses. Add the checked parity fixture alongside existing first-map fixtures. Publish it through the test harness and the existing sealed projection path. Exercise the new profile, independent proof rules, authenticated paged navigation, and lifecycle and property controls. Keep raw hosted files under local restricted evidence. Use portable fixture source for checked-in regressions. |
| `docs/verification/PROP-00{1,2,3}*.{md,yaml}`, `docs/verification/managed-extraction-issue-12-architecture-map.md`, `README.md`, `ARCHITECTURE.md` at repository root | After implementation, bind unchanged guarantees to the exact candidate and reconcile descriptive operator and architecture guidance. Record working and failing evidence. The ticket amendment links the approved design snapshot. |

The feature's existing UI modules own the new presentation. Storybook consumes them in one direction. The application keeps its existing providers, CSS tokens, icons and viewport library. This design adds no database tables and keeps the existing source authorization policy. It updates the local trusted skill once dispatch can write the approved paths.

## Types and signatures

### Work state and admission

Extend the existing TypeScript application contracts with the following fields and named inputs. Parse hosted inputs and outputs with the existing schema boundary. The work-context document is caller-authored and content-addressed. It is staged at a worker-chosen path and bound to the task request digest.

```ts
/** Identifies outstanding work using coordinates in the full pinned snapshot. */
interface PendingSourceRegion {
  readonly seedId: string;
  readonly path: string;
  /** Omit for a whole pinned file, including an empty file. */
  readonly range?: AssignedSourceRange;
}

/** Identifies a missing proof without including the provider's raw explanation. */
interface RequiredClaimEvidence {
  readonly candidateKey: string;
  readonly ruleId: string;
  readonly owner: 'source' | 'target' | 'relationship';
  readonly role: string;
  readonly region: AssignedSourceRange;
}

/** Names a canonical fact already admitted under this exact project assignment. */
interface AcceptedClaimReference {
  readonly id: string;
  readonly ruleId: string;
  readonly sourceId: string;
  readonly targetId?: string;
}

/** Binds work metadata to a prepared project, accepted selection, and receipt frontier. */
interface SingleSessionWorkContext {
  readonly version: 1;
  readonly runId: AnalysisRunReference['runId'];
  readonly projectScopeId: string;
  readonly snapshot: ArtifactDigest;
  readonly selection: ArtifactDigest;
  readonly proofProfile: ArtifactDigest;
  readonly stage: 'component-inventory' | 'continue' | 'repair-proof';
  readonly pending: readonly PendingSourceRegion[];
  readonly missingEvidence: readonly RequiredClaimEvidence[];
  readonly acceptedClaimPages: readonly ArtifactDigest[];
}

/** Holds the last committed progress decision for a project. */
interface SingleSessionProgress {
  readonly proofProfile: ArtifactDigest;
  readonly lastWorkContext?: ArtifactDigest;
  readonly frontier?: ArtifactDigest;
  readonly correctiveTurnFor?: ArtifactDigest;
}

/** Reads the current project ledger under the active run and lease. */
interface SingleSessionWorkFrontier {
  readonly pending: Iterable<PendingSourceRegion>;
  readonly checkedDecisionArtifacts: Iterable<ArtifactDigest>;
  readonly previous: SingleSessionProgress;
}

/** Correlates one in-flight source write with a sealed manifest entry. */
interface SourceUploadIntent {
  readonly path: string;
  readonly sha256: ArtifactDigest;
  readonly byteLength: number;
}

/** Names the condition that blocked admission through a supported rule. */
type ClaimDeclineReason =
  | 'rule-unavailable'
  | 'incompatible-endpoints'
  | 'invalid-source-span'
  | 'missing-evidence-role'
  | 'binding-unproved'
  | 'conflicting-evidence';

/** Retains a declined proposal for local review of this exact attempt. */
interface DeclinedClaim {
  readonly localId: string;
  readonly ruleId: string;
  readonly reason: ClaimDeclineReason;
  readonly missingEvidence?: readonly RequiredClaimEvidence[];
}
```

- Add optional `workContext: { path: string, digest: ArtifactDigest }` to the request and its existing request parser. Bind the mode, project, pin, sealed manifest, accepted selection and assigned seed list before staging and when checking a result. The request names one current frontier. Its ranges limit the coverage the turn can advance. Full source stays mounted for context and for proof of both endpoints. Keep `InvestigationAssignment.ranges` for staged file slices in the existing batched path.
- Add optional `singleSessionProgress: SingleSessionProgress` to `ExtractionScope`. Persist the trusted profile digest when planning the project, before sending a selection request. Extend the admitted variant of `ExtractionAdmissionResult` with an optional `decisionArtifact: ArtifactDigest` and carry that digest in the saved attempt outcome. The artifact records checked claim references and decline decisions under the same run, project, task, turn and pin. The verifier emits the accepted rule and canonical IDs at the point where it independently admits a fact. The context builder reads receipt pages by the existing project and ordinal key. Each accepted-claim page contains only checked IDs, rule IDs and endpoint IDs from that project's receipts. Stage pages by digest once per environment generation and link them from the current work context. A newer receipt appends a page if it has new facts. Comparison and composition use canonical IDs to collapse repeated entries.
- Keep `check(input: CheckExtractionCandidate, signal: AbortSignal): Promise<ExtractionAdmissionResult>`. Append optional `workContext?: SingleSessionWorkFrontier` to `prepare(indexed, scope, selection, signal, beforeSourceRead)`. Use an internal `ExtractionStore.singleSessionWork(lease: ExtractionLease, project: ExtractionScope): SingleSessionWorkFrontier | undefined` read. Read pending regions and receipt references with keyset pages under the active run and project. A stale lease returns no context. Keep all pending regions in the ledger. An oversized work-context document may be paged as metadata inside the same session, with every page included in the bound root manifest. This is the same project assignment for every turn.
- Derive the frontier digest from sorted independently checked region and missing-proof identities. Use canonical proof key, role, owner and pinned range for missing evidence. The verifier offers a specific required range only when it can locate that role from checked source. Unknown context remains unresolved. The progress key omits turn-local IDs and model prose.
- `saveInvestigation(input: SaveInvestigationCheckpoint): boolean` remains the atomic write. The next scope carries its context or terminal decision. Commit the receipt, dispositions, decision artifact pointer and next work together. Keep the raw artifact and decision artifact worker-local. The authorized coverage view uses stable reason codes, affected paths, safe summaries and pinned verification links. It discloses only the selected run and publication.
- Extend the existing `ManagedStagingCheckpoint` with optional `pendingSourceWrites: readonly SourceUploadIntent[]`. Bind each bounded in-flight set to the current environment and sealed request. Write the intent before sending and clear it when recording the acknowledgment in the same journal. The file-count and byte limits of the transport govern a transfer call. The sealed membership remains complete.
- A new `workContext` version is bound to the matching trusted skill and role profile. Before dispatching a pre-repair unfinished single-session plan, hold it at the original pin when it lacks the context or uses a mismatched profile. Reuse the prior compatible path for existing batched plans. Preserve completed publications and their receipts. The held run can later follow the approved same-pin restart procedure. This design uses additive JSON fields in existing rows and schemas.

### Checked entities and presentation

```ts
/** Describes the visual role of an independently proved architecture entity. */
type ArchitectureDisplayKind =
  | 'client-app'
  | 'http-server'
  | 'worker'
  | 'database'
  | 'external-system'
  | 'shared-module'
  | 'http-operation'
  | 'work-item';

/** Gives the canvas a stable card type and a source-supported technology label. */
interface ArchitectureElementPresentation {
  readonly kind: ArchitectureDisplayKind;
  readonly technology?: string;
}

/** Identifies the authorized page containing a node in one scope. */
interface ComponentPageLocation {
  readonly scopeId: string;
  readonly cursor?: string;
}

/** Returns a graph location the viewer can open through authorized component pages. */
interface ComponentSearchHit {
  readonly elementId: string;
  readonly label: string;
  readonly path: readonly ComponentPageLocation[];
}

/** Reads published component names and locations for one workspace generation. */
type ReadComponentSearch = (
  publicationId: string,
  commit: string,
  search: string,
  signal: AbortSignal,
  cursor?: string,
) => Promise<{
  readonly items: readonly ComponentSearchHit[];
  readonly nextCursor?: string;
}>;

/** Supplies checked pages and navigation actions to both canvas renderings. */
interface RepositoryArchitectureNavigation {
  readonly focusedElementId: string | null;
  readonly onFocus: (elementId: string | null) => void;
  readonly onLocate: (hit: ComponentSearchHit) => void;
  readonly onOverview: () => void;
}
```

Add optional `presentation: ArchitectureElementPresentation` to `ArchitectureElement` and the corresponding persisted and view parsers. Keep the existing function, method, and call kinds. Check technology from applicable source before displaying it. The card derives its icon and caption from the typed presentation. It uses the existing checked element name and evidence link. The worker derives containment and stable entity IDs from checked declarations, runtime mounts, bindings and pinned source coordinates. Each eligible source region keeps one primary owner in the ledger. A shared module can have multiple verified consumers without changing ownership. Labels and coordinates from a model cannot establish identity or containment.

Add a `component-search` variant to `WorkspaceQuerySchema` with commit, publication ID, normalized query and opaque cursor. Use the existing authorized view result parser and private route. Page a bounded span of `repository_map_page` rows from the exact selected generation by scope and page cursor. Derive a hit's ancestor scopes from the sealed graph and locate their containing pages using the same generation. Continue this lookup if the server work budget is reached. Bind the search cursor to workspace, generation, pin, normalized query and immutable page position. Return compact locations and labels through the existing private view service. On selection, load the pages on the hit's path, expand its ancestors, and locate the node. **Inspect** remains a separate command. Show a search-in-progress state while more pages remain and a no-results state after exhaustion. The app keeps one expansion set, focus, inspection opener, viewport and optional local position overrides per displayed generation. The shared canvas and directory take the navigation props and the same page data. Storybook supplies a fixture reader with the same shape. Product reads retain their workspace authorization.

## Call stack

### 1. Accept and stage one project snapshot

```text
Authorized setup → pin repository and branch → complete tracked Files inventory
  → evaluate pinned narys.toml and .narysignore → discover eligible projects
  → index eligible source and retain index gaps → seal one project snapshot
  → reserve one hosted environment → authorize → resume upload journal
  → check complete source availability → select and verify ontology modules
  → create the component-inventory request under the accepted selection
```

The snapshot contains every eligible tracked first-party path, including policy-selected source outside the compiler index. Read-only SCIP postings and compiler imports propose leads and exact local targets. The selected ontology vocabulary guides the semantic pass. The first turn examines runtime boundaries, entry points, shared and disconnected source, responsibilities, and source-supported dependencies. Its coverage records identify what was checked. The verifier derives ownership from declared entry, mount, invocation, schema, connection or import evidence. First-party imports may establish structural dependencies. Runtime relationships require the corresponding runtime binding evidence.

### 2. Verify and advance a delta in the same session

1. Load a chosen result by the journaled submission, root turn and expected artifact identity. Validate the envelope, checked selection, module scope, work context and exact pinned bytes. An invalid envelope, foreign artifact or unauthorized scope rejects the whole result. A failed proof declines its dependent claims and retains unrelated supported claims.
2. Read the trusted rule profile from `onboarding-claim-rules.ts` and the corresponding TypeScript proof checkers. Render the same profile as host-owned guidance in the request. Require the exact role on both endpoint nodes and the relationship. A diagnostic can reuse an existing checked span for a role only when the rule's independent proof verifies that role and anchor. The runtime verifies the returned candidate as submitted. The one correction is a new artifact with a separate receipt.
3. Compose verified components from checked endpoints, typed declarations and physical boundaries. Use the approved catalogue's concepts. Textual helpers and exported DTOs become shared modules only when checked declarations and first-party imports establish the structure. Browser, server, worker, database and external integrations must have supported runtime, schema or binding facts in their own right. A missing runtime descriptor outside the authorized source remains a coverage gap.
4. Compute outstanding work from unexamined regions and actionable proof requirements. Keep policy exclusions, index gaps and unsupported or ambiguous bindings separate. The continuation points to the specific unresolved source coordinates or proof slots. Accepted relationship IDs are reusable context. The skill emits new claims and only the local endpoint references necessary to express them. Settled workflow hints are retained as context while the prompt prioritizes the outstanding work. Unexamined work stays pending even if the full snapshot was received or traversed.
5. Compare the canonical frontier and admitted changes after validation. Progress requires a checked disposition or newly supported evidence relevant to outstanding work. Re-emitted facts, duplicate IDs and a changed explanation leave the frontier unchanged. After the first no-progress continuation, use at most one different, focused correction for that exact frontier when a supported next action and remaining deadline exist. Reuse the same session and stable context pages. A second unchanged result, or a stalled frontier without an actionable correction, records the affected regions as terminally unexamined with `no-analysis-progress`. Provider limits and unavailable source retain their own terminal reasons. A repeated artifact or stale receipt cannot consume the correction allowance or advance work twice.
6. Save the outcome atomically with work and reason. When all planned work has an outcome, use the existing bounded SQLite composition. Merge canonical facts and retain distinct evidence occurrences and valid boundary endpoints. Stage, seal and promote one generation under the current lease and workspace version. Pending work keeps Components pending. A sealed graph with verified findings and terminal gaps appears as **Partial coverage**, and zero verified findings uses the approved unavailable state. Derive status from the current run's project, region and binding coverage plus recorded index coverage. Policy exclusions stay visible and remain outside the required coverage denominator. Use the legacy scope list only for legacy runs.

### 3. Apply evidence rules to the new claims

Use the approved [background work and events relations](../ontology/background_work_and_events/relationships.md). Each new rule consumes checked source and returns role-matched locators for the endpoint and claim. The same proof can validate different repositories through framework and storage adapters that already parse their supported source. Use source shapes, resolved calls and typed bindings as the dispatch criteria. A Narys fixture pathname or candidate label supplies no proof.

Extend the existing proof cases as `webhook-event`, `webhook-receipt`, `receipt-trigger`, `trigger-eligibility` and `merge-scan-attempt`. Each uses the corresponding approved predicate shown below and the existing endpoint type IRIs. The rule profile names the endpoint roles and the proof cases identify every additional decisive locator. For `is attempt of`, try the applicable initial-analysis and scan proof cases independently. An artifact passes only for the case with matching endpoints and substantive evidence.

| Candidate | Source and target roles | Decisive independent source checks | Negative control |
| --- | --- | --- | --- |
| Delivery carries event | `decoded-event-type` → `signal-kind` | Mounted receiver and selected event decoding branch, accepted event discriminant, and occurrence or delivery identity tied to that branch. Represent possible behavior from source. | One string literal naming an event, an unsupported event kind, or a matching type with no occurrence identity. |
| Receipt accepts delivery | `durable-write-and-dedupe` → `receiver-acceptance` | Receiver acceptance reaches the durable insert or upsert, dedupe key and scoped identity match the incoming delivery, and the schema establishes the stored receipt. | Successful HTTP response with no durable write, unbound dedupe field, or receipt for a different repository. |
| Receipt contributes to trigger | `durable-receipt` → `pending-watermark-read-and-guards` | Follow the persisted receipt to the later read in the same repository or installation scope. Verify sequence and watermark predicates and activation guards. | Different scope, reversed watermark condition, or read of an unrelated row. |
| Trigger makes work eligible | `eligibility-guard` → `scan-work-state` | Check the scope and the guard that selects a particular work definition, such as a pending delivery or a due scheduled scan. Check the dispatch association to that item. | A timer or pending receipt with no dispatch, or evidence that establishes only eligibility offered as proof of lease acquisition. |
| Work attempt is attempt of | Initial analysis uses `claim-update` → `queued-write`. Merge scan uses `scan-lease-claim` → `scan-lease-state`. | Bind the dispatch and lease update to the same work key, backing state, and execution context. For initial analysis, check the queued pinned repository run as today. For a merge-scan attempt, check the scan state, lease acquisition and scan call in its own scope. | Swap a scan lease and initial-analysis item, keep the same predicate and reuse the other proof's roles. Reject in both directions. |
| Component, operation, and relationship containment | Applicable declaration, mount or binding roles from the selected module | Browser and web server need checked entry or mount evidence. Worker needs an app-owned start or dispatch anchor. SQL needs a checked driver or connection and the declared relation. External services need a checked provider or authenticated call binding. Shared source needs a declaration and independently matched first-party uses. | Identical labels with distinct mounts, an unused import offered as a runtime dependency, or a provider label supported only by an unrelated config literal. |

Extracting the existing webhook and merge-scan declarations adds static architecture evidence under #12. The implementation and acceptance of incremental merge processing stays in #14.

### 4. Recover exact work and render the authorized view

| Boundary | Expected recovery |
| --- | --- |
| Interrupted source or metadata staging | Recheck current access, read the saved journal and resume by environment plus path and digest. An acknowledged source file stays staged while that environment is healthy. Reconcile an unknown upload before sending that path. The installed SDK lists live files by path and byte size. Use those fields with the exclusive recorded write intent and proof that the host was in initial staging with no preceding turn and no other writer. If exact identity or confirmed absence remains uncertain, retain the attempt and disclose `source-stage-unconfirmed` under the existing bounded recovery policy. Leave the uncertain path in place for the healthy environment. |
| Provider accepted the send before SQLite saved its turn | Use the original submission identity, expected request and correlated root-turn events. Adopt only the matching accepted turn. A transport timeout cannot justify another submission. |
| Environment confirmed lost | Restore the last accepted selection, checked receipt frontier and unresolved work under existing recovery limits. Recheck authorization before reserving a replacement environment. Transfer the same sealed source there once and stage the current context. |
| Receipt or final publication interrupted | Incomplete saves leave the prior lease-visible checkpoint intact. Replay observes the matching receipt, terminal disposition and graph seal once. Wrong revision, workspace, attempt, turn or profile leaves the run unadvanced. |
| Workspace open | Read the authorized summary, sealed pages, search hits and observation evidence at the same pin and generation. Components and the canvas share expansion and focus. Page loading, coverage changes and inspector open or close preserve the selected generation, pan and zoom. |

Lay out the app-owned canvas by relationship direction with stable role and identity tie-breakers. Assign columns to entry, execution and dependency groups when checked relationship direction supports that order. Place disconnected components and cycles deterministically without inferring containment. Use the reference's fitting overview, typed cards, grouped outlines, routed arrows and readable labels. Changing the expansion state retains viewport. Clicking a node body or locating it from the Code map focuses that node and keeps direct neighbors and edges legible. Dimming applies to other visible elements. Empty canvas clears focus. Use separate ghost controls for expand and inspect, with keyboard focus and return behavior. The overview action returns to the fitting root view. Dragging uses the explicit handle and transient positions. Preserve individual evidence occurrences when compatible collapsed edges share a label. A collapsed edge opens the exact verified detail and keeps decisive source excerpts on both sides. Preserve existing workspace actions, source links, partial coverage and Files navigation around the shared renderer.

## Test plan

| Case and boundary | Required observation on the candidate |
| --- | --- |
| Untouched saved artifacts and corrected positive control, offline | Reproduce the baseline records digest and nine relationships with four original artifacts. Assert 132, 123, 120 and 120 remaining paths, plus all recorded span counts. In a separate diagnostic artifact, reuse the original spans in the required endpoint roles and admit 12 relationships. Omit a link or change its pinned bytes and assert the corresponding claim stays out. Originals remain byte-identical. |
| Single-session recorder through normal setup, worker, SQLite and managed service boundary | A configured project above the previous file and byte limits stages every eligible SHA-bound path, including an out-of-index file. Files contains the complete tree. Storybook, a sibling project and local-only compiler context stay outside hosted work. Healthy turns use one environment and one upload acknowledgment per source path. Continuations receive the exact outstanding regions, accepted claim pages and missing-role reasons. One repeated candidate adds no work. Progress applies only to checked changes. A stalled corrective turn produces the exact terminal explanation and one partial publication. Exercise complete and unavailable outcomes too. |
| Evidence rules on pinned Narys and a non-Narys TypeScript fixture | Accept the documented source-backed relationships with their endpoint roles. Exercise the event and component negative controls above, including the swapped initial/merge claim. Confirm partial relationships remain inspectable as unresolved with the correct path and reason. Preserve distinct same-endpoint occurrences and use shared canonical identities. Untyped or independently unsupported claims stay outside the supported graph. |
| Existing recovery and scheduler controls | Exercise worker restart before an upload, after hosted file creation with acknowledgment lost, before and after accepted submission, after artifact read, during receipt save and before promotion. Include an uncertain same-size staged file without valid write-intent provenance. Exercise hosted environment loss, fresh access denial, foreign pin, turn, profile and replay. Run the existing 66-project recovery control. Reopening retains one accepted selection and current frontier, resumes unfinished work, and publishes one sealed graph. |
| Coverage summary and protected reads | On a normalized run with a null legacy scope field, verify that 120 unexamined paths and 39 other gaps yield **Partial coverage**, with per-path phase and distinct reason groups. A terminal gap cannot describe itself as pending. Verify clean coverage, unsupported projects, pending, partial and unavailable states. Deny anonymous, wrong-pin, wrong-workspace and foreign-publication search, evidence, coverage and scope reads. |
| Storybook first, then app comparison | Use the Full Repository story as the visual and interaction target for the app-owned renderer in the Managed first map story. Share a checked fixture that includes client, server, worker, database, external dependency and shared-module cards, an expandable scope, a collapsed boundary edge, and pinned source on both ends. Use the existing browser fixture server to seed the same graph as a sealed projection and open it through the normal signed-in app with isolated SQLite. Use Chromium at 1440 × 900 and 390 × 844 with matched theme and starting viewport. Capture root, expanded, focused, inspector-open and partial-coverage states. Exercise search into unloaded scope pages, keyboard and pointer focus, clear on empty pane, ghost actions, drag, return to overview, both pinned excerpts, and no viewport reset on expansion or coverage changes. Report any unexplained visual or interaction mismatch. Use the real published graph to judge content depth and coverage separately. |

### Existing guarantees and failing witnesses

| Property | Deliberate failure the exact-candidate test must catch |
| --- | --- |
| PROP-001 · Revision-bound disclosure | Remove the context-page project or authorization fence and offer a foreign path or stale selection. Corrupt a Code map search cursor's publication binding. The worker sends no source or metadata outside the authorized project and the private reader returns no foreign names, coverage or excerpts. |
| PROP-002 · Atomic publication | Skip saving the remaining frontier or permit sealing with a pending region. Inject a failure between storing admission output and the next-work pointer or during final exposure. The recorder detects lost work or early visibility. Reopening emits at most one correct publication. |
| PROP-003 · Contiguous advancement | Bypass the current lease or existing pointer fence and replay an earlier accepted result after a newer view is current. The replay must fail to advance the pointer. Retain the registered continuity case and all existing adverse controls. |

Run the registered checks and bind each passing case and failing witness to the exact repaired source through the existing formal verification process. Keep prior manifests and approvals historical. Run the existing `pnpm test`, `pnpm test:integration`, `pnpm test:browser`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm check:boundaries` and `pnpm format:check` commands. Run the Storybook package's existing render and build scripts. Render Storybook before app wiring and compare after wiring. Independent verification checks the final candidate under `REVIEW.md`.

### Exact proposed additions to issue #12 acceptance

Add the following to the existing acceptance text. Keep AC-01–11, their dependencies and live gates. The additions qualify explicitly enabled single-session onboarding.

> **AC-10 addition · CONF-021–025 and the single-session experiment.** With isolated SQLite and the existing recorder, stage the complete eligible pinned first-party project snapshot. Verify one healthy managed session, no source bundle splits, one source transfer per file for each environment generation, and exact continuation work with accepted claims and missing evidence. Replay the four original artifacts from the saved `0c4ec00` run and the separate endpoint-evidence positive control. Verify honest terminal gaps after repeated output, separate phases and reasons, claim-specific declines, rejection of mismatched event or queue proofs, authorization and recovery, and one sealed graph. Retain the 66-project recovery regression and PROP-001–003 checks and failing witnesses.
>
> **AC-11 addition · CONF-026, UX-011 and Full Repository parity.** Compare Storybook and the live renderer with the same checked fixture and matched theme and viewports. Verify the overview, typed cards and icons, edge routing and labels, locating and focusing components, synchronized expansion, preserved viewport, and authorized pinned inspection. The live acceptance remains actual GPT-6 Luna onboarding through the normal picker on the approved config-only Narys fixture. Confirm complete pinned Files, zero Storybook source in compiler staging, index and hosted work, one sealed map, expandable runtime and integration components, and truthful per-path coverage and partial-summary status. Verify every decisive handoff in the existing four-workflow checklist against both pinned excerpts. Report which workflows pass and which are missing. Recorder results and the curated display fixture remain local verification evidence.

The existing live case uses a config-only child of `d97c1c0e46634dc8ca5f211747c62a37edd71da2`, tree `2fd2931a8a343180802117bf32039d26e932fa3f`. Record the actual hosted commit, confirmed source contents and the separate app and worker candidate at preflight. Walk through setup including the POST configure-permission check and SQLite worker claim, sign-in through protected workspace read, GitHub App access through pinned inventory, and managed extraction through checking and sealed publication. Keep the owner-run revocation gate separate. [Canonical live case](../../SPEC.md#conf-026--live-map-of-the-eligible-narys-app)

## Least confident decisions

| Decision | Proposed resolution and approval impact |
| --- | --- |
| Evidence profile and decline handling | Approve a versioned work-context addition and a single worker-owned rule profile shared with the skill. Keep explicit endpoint certification. The three handoffs prove the role guidance can recover useful edges. Broader event rules still need proof fixtures with actual and mismatched bindings. Review this as an admission implementation change within the current guarantees. |
| Stalled continuation | Approve one focused corrective turn per unchanged frontier, when an independent rule names an actionable change and the current deadline allows it. Then record `no-analysis-progress` with the exact pending paths. This limits repeat work and makes the progress decision reviewable without expanding source authority. |
| Ambiguous file write | Use recorded exclusive staging provenance for a matching listing before the first turn. If that provenance is unavailable, the installed SDK's path and byte size alone cannot establish identity. Keep the source in place and show an actionable blocked outcome after bounded reconciliation. Verify the provider behavior separately at live preflight. |
| Search and visual parity | Approve a private, generation-bound search using existing sealed component pages and app-owned shared rendering. The exact column placement of an arbitrary graph depends on its checked endpoints and edges. Compare against identical graph data at both viewports. Treat source scope, checkout revision and workspace actions as contextual differences. Keep production independent of the curated fixture. |
| Release boundary | Keep the experiment opt-in and retain the established fixture recipe and owner revocation gate. Live breadth and timing need the separate CONF-026 run. Approve this design and the exact ticket amendment before reserving another supervised attempt. |

This draft is local planning evidence. Production and Storybook changes, hosted execution, fixture provisioning, GitHub writes, revocation and integration remain deferred.
