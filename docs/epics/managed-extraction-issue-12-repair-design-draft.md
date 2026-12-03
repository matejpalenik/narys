# Program design for the #12 onboarding repair

**Draft for approval for PR #16.** Start at `4f775b2151b693c53a67b2ebdb893acc25ddb760`, with product source `93b870174e2b5b8aa7b5300f2255a33a33175f3d`. Apply baseline `0ce4779a7d9c`, design `089176ac1bbc`, and ticket `0247ecce5969`. This draft addresses the failed independent review of that head. Reuse AC-09–11, CONF-024–026, the approved ontology registry, and UX-011. The local positive recorder pin is `47b43af34620cc2165036e130fea7a762e7ba190`. The live acceptance at that pin and the operator's GitHub App revocation check remain open. #13 owns manual retry and #14 owns merge processing and cutover. [Baseline](../approvals/managed-extraction-issue-12-baseline.md) · [Approved design](../approvals/managed-extraction-issue-12-design-089176ac1bbc.snapshot) · [Approved ticket](../approvals/managed-extraction-issue-12-ticket-0247ecce5969.snapshot) · [Specification](../../SPEC.md#8-repository-architecture-map-amendment) · [Architecture](../../ARCHITECTURE.md#5-domain-and-data-architecture) · [Epic](../approvals/managed-extraction-epic-14fddc7991ee.snapshot#integrated-acceptance) · [Previous repair evidence](../verification/managed-extraction-issue-12-architecture-map.md#handoff-coverage-and-recovery-repair)

## Files

Application paths are relative to `apps/narys`. Keep local verification distinct from the hosted task, selection, and fragment contracts. Keep the existing SQLite tables, authorized workspace API, Code map, canvas, and inspector. [ADR-0023](../adr/adr-0023-repository-index-and-semantic-extraction.md) · [UX-011](../../EXPERIENCE.md#17-repository-onboarding) · [Design system](../../DESIGN.md#3-local-storybook-preview)

| Existing file or path | Responsibility |
|---|---|
| `src/feature/architecture/infrastructure/analysis/onboarding-evidence-rules.ts`, `onboarding-storage-evidence.ts`, `onboarding-program.ts` | Establish effective browser destinations, compatible store and worker guards, and the installation token's value flow. Reuse bounded source tracing and emit the decisive excerpts. |
| `src/feature/architecture/infrastructure/analysis/ontology-evidence-checker.ts`, `cross-project-calls.ts` | Check the relevant compiler and execution context for each endpoint, prove the join, and preserve call occurrences. |
| `src/feature/architecture/infrastructure/analysis/extraction-bundle.ts`, `investigation-plan.ts` | Seal ordered local inputs, checkpoint a blocking source read, and load checked context from the original assignments. Reuse current authorization and staged source validation. |
| `src/feature/architecture/infrastructure/analysis/extraction-verifier.ts`, `src/feature/architecture/application/extraction-admission.ts` | Keep written references distinct from resolved bindings. Record keyed gaps, compose canonical entities, and validate both detail and group endpoints before staging. |
| `src/feature/architecture/application/extraction-ports.ts`, `repository-analysis.ts`, `src/feature/architecture/infrastructure/stores/extraction-store-sqlite.ts` | Own preparation recovery, exact receipt and membership writes, and bounded composition coverage reconciliation under the existing lease. Persist new local fields in existing scope and receipt JSON. |
| `src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite.ts`, `src/feature/architecture/ui/analysis-coverage.tsx` | Read current keyed memberships through existing authorized reads. Give verification gaps a distinct phase label in the existing coverage panel. |
| `tests/integration/onboarding-source-evidence.test.ts`, `pinned-onboarding-handoffs.test.ts`, `managed-extraction-protocol.test.ts`, `tests/fixtures/repository-workflow.ts` | Add pinned positive controls, independently submitted negative fragments, and real SQLite recorder cases for deadlines, joins, and coverage. |
| `tests/browser/managed-repository.spec.ts`, `tests/fixtures/first-map.ts`, `docs/design/prototypes/canvas-storybook/src/ManagedFirstMap.stories.tsx` (repository root) | Show the phase distinction through the existing first-map composition, then compare the running app. Exercise the resulting graph and pinned inspector without a new interaction. |
| `docs/verification/PROP-001-revision-bound-disclosure.{md,yaml}`, `PROP-002-atomic-publication.{md,yaml}`, `PROP-003-contiguous-map-advancement.{md,yaml}`, `managed-extraction-issue-12-architecture-map.md` in that directory (repository root) | Record refreshed correspondence, controls, and failing witnesses after implementation and bind them to the new source revision. |

## Types and signatures

The following are proposed local contracts owned by the existing `extraction-ports.ts`. Use `ArtifactDigest`, `AssignedSourceSpan`, `TaskAttempt`, `ExtractionScope`, and `StartingMap` from their current owners. The strings marked as digests or keys come from canonical worker data. A hosted fragment cannot supply a checkpoint or a binding key.

```ts
/** Identifies one call occurrence in one accepted compiler project. */
type BindingKey = string;

/** Records that an existing binding gap can be closed by a checked occurrence. */
interface ResolvedBinding {
  readonly key: BindingKey;
  readonly projectScopeId: string;
  readonly path: string;
}

/** Announces the exact pinned source read that can block an investigation. */
interface PreparationRead {
  readonly path: string;
  /** The primary source or binding seed whose preparation needs this read. */
  readonly seed: string;
  readonly kind: 'primary' | 'context' | 'follow-up';
}

/** Locates one bounded source window independently of a hosted attempt. */
interface PreparationCheckpoint {
  readonly plan: ArtifactDigest;
  readonly ordinal: number;
  readonly sourceOffset: number;
  readonly windowEnd: number;
  readonly followUpKey?: string;
  readonly read: PreparationRead;
}

/** Returns the admitted graph and exact gaps its verified bindings can close. */
interface ComposedExtraction {
  readonly map: StartingMap | null;
  readonly resolvedBindings: readonly ResolvedBinding[];
}
```

Add the checked `BindingKey` to the optional binding field of `ExtractionPathCoverage` and to internal cross-project invocation records. Derive it from run and source identity, the sealed compiler-project identity, invocation path and byte start, and the written reference bytes. Use the same key for the original gap, any locally checked follow-up, and the joined result. Keep the neighborhood digest used to deduplicate a follow-up separate from the key of each call it may resolve. Add the verified resolutions to `ExtractionAdmissionResult` and the terminal `ExtractionScope` receipt. Keyed coverage groups use a separate stable ID per binding. Keep purely path-based groups for unexamined source and unrelated limitations.

Extend the existing scope cursor with the sealed plan digest, an optional live preparation checkpoint, and a bounded record of primary offsets and context reads already disposed in the current window. An expired receipt records its own read and keyed or path disposition even without a `TaskAttempt`. Retain existing attempt, staging, and turn fields. Read older published receipts as before. If an unfinished run at upgrade lacks the new sealed plan or contains pre-repair admitted results, route it through the existing hold for an authorized same-pin restart. Keep its saved receipts. [Approved upgrade rule](../approvals/managed-extraction-issue-12-design-089176ac1bbc.snapshot)

```ts
/** Fences a source-read checkpoint under the current lease and exact project cursor. */
interface SavePreparationCheckpoint {
  readonly lease: ExtractionLease;
  readonly project: ExtractionScope;
  readonly checkpoint: PreparationCheckpoint;
}

/** Applies a bounded batch of verified binding resolutions before graph staging. */
interface ReconcileComposedCoverage {
  readonly lease: ExtractionLease;
  readonly resolvedBindings: readonly ResolvedBinding[];
}
```

| Existing owner | Proposed signature or compatibility rule |
|---|---|
| `ExtractionProtocol.prepare` and `ExtractionAdmissionInputs.prepare` | Extend `prepare(indexed, scope, selection, signal, beforeSourceRead)` with a worker-only callback that saves the pending read before I/O. Pass it through to `ExtractionBundle` and `InvestigationPlan`. A stale checkpoint ends the tick before the read. Keep input shape on the managed service boundary. |
| `ExtractionStore.savePreparation` | Add `savePreparation(input: SavePreparationCheckpoint): boolean`. Save the exact read under the active lease without releasing it. Return `false` on a stale fence, plan or cursor. |
| `ExtractionStore.saveInvestigation` | Keep `saveInvestigation(input: SaveInvestigationCheckpoint): boolean`. Validate the expected cursor and either the prepared attempt or the recorded expiry checkpoint. Commit the receipt, dispositions, resolved binding memberships, continuation, and lease release together. |
| `ExtractionProtocol.compose` and `ExtractionAdmission.compose` | Return `Promise<ComposedExtraction>` for the onboarding path. Use the same checked-fragment identities. The internal `joinCrossProjectCalls` result gives a map and the exact keys it resolved. |
| `ExtractionStore.reconcileComposedCoverage` | Add `reconcileComposedCoverage(input: ReconcileComposedCoverage): 'unchanged' | 'saved' | 'stale'`. `saved` releases the lease after committing a batch. `unchanged` permits staging with current scopes under the same lease. |

## Call stack

### Verify each handoff

`ExtractionAdmission.check` → `ExtractionVerifier.verifyFragment` → existing source and ontology checks → `OntologyEvidenceChecker.onboardingHandoffs` → rule-specific verification. Both planning hints and admission use the same rule families. A matching hint, name, or source span alone gives no proof of the relationship. Keep the existing evidence roles and limits. Preserve a legal partial claim when the approved ontology supports it. Keep an unproved relationship out of the verified graph and report its gap.

| Handoff | Proof at the accepted revision |
|---|---|
| Browser → Web server | Trace the registered page, client boundary, event invocation, effective request method, and route registration in the same application. Normalize a proven same-origin path using browser URL semantics before matching the whole route. Preserve the difference between literal and symbolic segments. A symbolic segment requires a pinned source value or guard that permits a concrete, nonempty segment. For the Narys control, trace the setup prop back to the checked configuration value and its validation. Preserve the possible-behavior basis. Reject unknown rewrites, an ambiguous receiver, a dot segment routed elsewhere, a constant empty result behind a helper, and a bare string type offered as reachability evidence. |
| Web server → SQLite | Follow the registered operation through the reachable call path, guards, exact database handle and transaction to the statement effect. Resolve the Drizzle table declaration and the inserted work fields, including workspace, revision, queued state, and due time. For a supported write whose table cannot be resolved, keep only the claim allowed by the backend–SQL bridge. |
| SQLite → Worker | Pair that exact write with the worker entry, actual clock and workspace arguments, same database and table binding, eligibility predicate, post-select guards and lease update on the selected row. Establish a feasible path from the inserted field values to the running lease update, including the selected revision and tracked-branch guard. The clock comes from the actual invocation chain. A fixed impossible clock, contradictory guard or different database prevents the handoff. |
| Worker → GitHub | Trace the configured installation identity and repository to the request, validated successful response, token value, and the authorized GitHub operation that consumes the same value. For the Narys control, prove the fresh response's token reaches the return value, prove cached token writes have that same origin, and follow the worker's credential through to the Git HTTP authorization setting for the wired repository fetch. A nearby token request, a substituted constant, or an unrelated operation leaves the credential binding unresolved. Keep user OAuth separate. |

### Check and compose a cross-project call

1. The caller receipt checks the invocation and written-reference roles in its owned assignment. An invocation that needs a cross-project target retains a verification gap with its binding key until the target is proved. A checked local runtime binding needs no cross-project gap. The target receipt independently checks the eligible declaration and its byte range in its own assignment. Keep the exact project, request, accepted turn, registry, manifest, and source references for both sides.
2. `ExtractionAdmission.compose` → `ExtractionBundle.joinCrossProjectCalls` loads each checked assignment's bounded staged source and validates its recorded bytes, allowed paths and sealed compiler links at the same pin. Retain the source neighborhood needed for resolution and the call's execution path. Include relevant import and re-export chains, imported initializers and side effects, reachable setup calls before the invocation, and receiver allocation, class or prototype writes, and escapes. Inspect the target's relevant declaration and initialization context under its own checked assignment. A caller's compiler resolution can nominate the destination. It cannot authorize reading arbitrary source or substitute for the target's checked record. Use only the scoped linked bytes and per-project compiler resolutions. Apply the existing per-assignment source and evidence limits. Keep all additional work local.
3. Use `OntologyEvidenceChecker.binding` with the checked context, including intervening effects that can change the binding. Join only when one concrete runtime target remains attributable to the verified declaration and both sides still agree on the pin. Missing source, omitted reachable effects, ignored paths, wrong pin or turn, ambiguous candidates, or a rebound receiver keep the original gap open. A type-only import supplies no runtime proof. Record a readable binding reason through the existing coverage contract. A local same-project follow-up remains bounded by the approved plan. The join creates no new hosted job.
4. Compose detail nodes by verified canonical identity. Deduplicate receipt replay of the same occurrence. Preserve separate invocation/target relationships where an overlapping compiler configuration resolves the same source span differently. Key an occurrence with its caller compiler context and resolved declaration, and retain that context in the inspector's existing claim details. When one canonical node appears under several compiler contexts, select its stable placement in the completed scope tree and retain each checked relationship's original context. Build or reuse an expandable representative for each endpoint's actual placement. Derive edge group IDs from those representatives after deduplication. Use the same evidence claim on the collapsed and expanded edge. Validate the scope, both detail endpoints, both required group endpoints, and the claim before staging. An unprovable placement for one edge records its binding as unresolved while other admitted findings remain eligible.

### Recover preparation and account for coverage

1. `RepositoryExtraction.runDueWork` → `ExtractionBundle.plan` seals an ordered vector of eligible project-owned paths from the existing pinned manifest, inventory, and policy. Store its digest with the cursor. A primary window covers at most 72 original offsets. Keep the 400,000-byte request ceiling, 64 active project slots, 110-second tick, 120-second lease, and 15-minute investigation deadline. `prepare` packs as many eligible paths and required context as fit. The cursor addresses original offsets, so dropping a failed path cannot renumber later work. Retain only the current window's sparse dispositions while preparing it.
2. Before awaiting a blob that can block preparation, the planner saves `PreparationRead`, including the dependent seed and kind of read, under the same lease. When the tick ends early, resume the same ordinal, window and deadline. Preserve the newest fenced read when saving backoff or releasing the lease. Clear it only when the matching prepared attempt or terminal receipt is durable. At expiry, use the saved checkpoint to record one failed receipt with an extraction gap for the affected primary path or follow-up seed. Explain a required context read by its verified affected seed and authorized blocker path when available. Skip only the recorded failed item in the next preparation under that window. Keep earlier healthy inputs and later work pending so they can be packed again. A failed follow-up consumes only its queued binding, preserves the primary cursor, and leaves its existing unresolved proof visible. If an already prepared attempt expires, account for its exact owned paths or follow-up seed. The expiry branch needs only the local checkpoint or prepared assignment. It makes zero blob reads, reserves, uploads, or submissions. An absent or invalid sealed plan uses the existing planning failure or upgrade hold. A project may finish only when no eligible path or saved follow-up remains pending.
3. In `SqliteExtractionStore.saveInvestigation`, confirm the active run, workspace version, unpublished state, manifest, ordinal, cursor, and current checkpoint under an immediate transaction. Write the immutable outcome, update only its exact pending memberships, reconcile resolutions for the same project and binding key, and save the continuation with lease release. A stale writer has zero effects. A failpoint anywhere in this transaction preserves its preceding state. Initial map publication remains pending while any project still owns initial work.
4. The verifier derives per-path coverage from owned seeds and independently checked evidence. An examined written-only call that needs a cross-project target gets a keyed verification gap. Use a reason such as “No target declaration verified in the other project's checked source.” When a partial fragment has a limitation with no precise path, report “The investigation reported a limitation without identifying a path” at the authorized owned-seed group. List that group's assigned seed paths as the affected search scope. For a precise gap, retain its phase and reason through the existing disclosure rules. A checked same-project follow-up closes only the matching binding key. Retain unrelated gaps on the same path and all historical receipts. Derive summary status from current indexed memberships. [Coverage and disclosure](../../SPEC.md#8-repository-architecture-map-amendment)
5. After all planned work has terminal outcomes, compose the graph and use the exact resolved cross-project keys from validated edges to reconcile current coverage. The store applies at most 64 changed keyed memberships in a tick and derives the affected project statuses from remaining active groups in the same transaction. Recompute the same join after interruption and select only still-active memberships. Replaying a closed key is a no-op. Stage when reconciliation reaches `unchanged` and bind pages to the finalized coverage digest. Preserve the existing graph seal, lease, workspace-version, and empty-pointer checks in `publish`. Both empty and supported graph outcomes use the reconciled coverage. The protected summary and coverage reads filter by current membership, exact pin and authorization. They expose unresolved verification separately from unexamined extraction. The existing canvas and Code map share expansion state and retain pan, zoom and inspector focus.

## Test plan

Run the cases through the real local worker, recorder, and SQLite when the guarantee depends on scheduling or publication. For semantic negatives, submit a validly shaped fragment with updated pinned source spans that still proposes the disproved edge. Check admission and publication independently of whether discovery suggests the candidate. Keep the stock configured-scope, 66-project recovery, replay, and positive `47b43af` controls.

| Test assertion | Positive and negative observations | Traceability |
|---|---|---|
| `checks the effective request and all pinned onboarding handoffs` | Positive pin publishes Browser, Web server, SQLite, Worker and GitHub, with the setup chain and both decisive sides inspectable. Separate variants use a normalizing dot segment, an encoded always-empty helper, a same-path route in another app, a wrong SQLite binding, an inverted row guard, an impossible actual clock, and a substituted installation token. Each bad edge stays absent, its unresolved reason stays visible when proposed, and unrelated admitted edges persist. | Ticket AC-11, epic AC-01 initial map, CONF-026, SPEC-026, PROP-001 |
| `checks cross-project effects before joining a call` | The direct import and an imported no-op setup publish one edge with both excerpts. A setup that replaces the target method leaves it unresolved. Omit the declaration, substitute wrong-pin or wrong-turn evidence, use ambiguous targets, and require a first-party context path that is ignored or unavailable. Assert an explicit gap and no cross-assignment staged bytes. Repeat an accepted result and assert one edge effect. | AC-09–10, CONF-022/024–025, SPEC-026/033/039, PROP-001–002 |
| `expires exactly the blocked preparation after SQLite restart` | One unreadable primary file lies between healthy files. Exercise both a persistent read error and repeated worker tick timeouts. After crossing the deadline and reopening SQLite, require one expiry receipt for the exact path, zero remote work for that receipt, and eventual analysis of the files before and after it. Repeat with a blocked follow-up context read and an already prepared attempt. Inject a write failure after receipt insertion and test the stale writer. Require unchanged preceding state, one logical outcome after retry, and publication only after the remaining initial work receives outcomes. | AC-09–10, CONF-024–025, SPEC-027/036–038, PROP-002 |
| `reports active path and binding gaps without stale memberships` | An accepted partial fragment with no limitation span shows its owned seed group and readable verified-scope reason. An invocation with no checked target stays unresolved. A successful checked follow-up removes exactly one binding gap, leaves a second gap on the same path, and preserves the historical receipt. Include an all-resolved control, a sibling unexamined path, and a forged group, wrong pin, foreign cursor and revoked-role control. Compare authorized summary, group paths and complete Files. | AC-09–10, CONF-024–025, SPEC-024–028/036–039, PROP-001–002 |
| `keeps composed relationship endpoints and pinned evidence reachable` | Overlapping compiler projects resolve one source span to two different declarations. Both edges lead to existing collapsed group and detail endpoints, and each inspector opens its original call and destination evidence. Also verify a genuinely shared entity appears once, replay adds no relation, and a missing representative cannot stage a dangling edge. Compare the shared Storybook and app components for phase labels, viewport, keyboard and inspector behavior. | AC-10–11, CONF-025–026, SPEC-039–040, UX-011, PROP-001–002 |
| `publishes one sealed first map without advancing an existing pointer` | Interrupt coverage reconciliation, page staging, and the final transaction separately. Assert no readable staged graph or incomplete publication and exactly one generation after replay. Give the worker a newer current pointer and require it to remain selected. Re-run the existing continuity model with its approved bounds. | AC-10, CONF-025, SPEC-012/021/023/027/038–039, PROP-002–003 |

Retain the existing formal witnesses. Demonstrate that each new mutation fails at an intended assertion, then rerun the restored exact source and bind the results to its digest.

| Property | Additional failing witness |
|---|---|
| PROP-001 · Revision-bound disclosure | Use endpoints alone for a cross-project proof or remove the check on a current coverage group's exact pin. The recorder must detect the falsely supported edge or unauthorized coverage read. |
| PROP-002 · Atomic publication | Reapply the deadline fallback to every remaining path or skip binding-key reconciliation. The worker must detect lost healthy work, an incorrect active gap, or premature publication. Interrupt the revised checkpoint and sealing writes to verify rollback. |
| PROP-003 · Map continuity | Remove the empty-pointer or workspace-binding fence on the path from reconciled coverage to staged promotion. The existing newer-pointer witness must fail. Preserve the merge-continuity model and current assumptions. |

## Least confident decisions

| Decision for approval | Recommendation and constraint |
|---|---|
| How much static context is enough to admit a handoff or a call | Require the applicable positive proof above. Keep the binding visibly unresolved when the checked context cannot rule out a relevant redirect, incompatible guard, credential substitution, or receiver rebinding. Preserve the supported `47b43af` positive journey as an acceptance control. If proving that journey requires a wider source boundary or a changed inference rule in the approved ontology, surface it as a blocker for separate approval. |
| How much preparation state to persist | Persist the exact current read and one bounded window before remote source I/O. Repacking its healthy prefix can cost repeated local work. It retains the existing batched request size and lets expiry proceed through local state. Reuse one guarded checkpoint writer and the existing coverage table and scope JSON. Require the 66-project recovery and the worker budget controls in review. |
| How to position canonical nodes under overlapping compiler configurations | Keep one canonical detail node, choose a stable authorized group from its actual placement, and retain the original checked compiler context on each occurrence. Derive collapsed edge endpoints after placement. This uses the approved canvas and avoids duplicate semantic entities. |

**Approval pending.** Approve the exact draft before updating the approved design reference in #12. A separate supervised repair authorization is required before implementation. This draft changes the implementation plan under existing acceptance and source boundaries.
