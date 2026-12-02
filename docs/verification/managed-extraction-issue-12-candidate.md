# Issue #12 candidate evidence

The product owner approved [baseline `0ce4779a7d9c`](../approvals/managed-extraction-issue-12-baseline.md) on December 2, 2026. Its application base is `ec255966244f09085823335bb1fbf799fa85cb96`. [Draft PR #16](https://github.com/matejpalenik/narys/pull/16) contains the candidate and the review repair. [Ticket and acceptance checks](../epics/managed-extraction-tickets/02-publish-initial-map.md)

## Local checks

| Check | Observation |
| --- | --- |
| Hosted input scope (CONF-011) | The bundle included a relative value import between two supported TypeScript projects and kept unrelated and type-only references outside the assigned source set. Staging rejected a raw SCIP artifact and an import summary with an out-of-scope endpoint. [Protocol test](../../apps/narys/tests/integration/managed-extraction-protocol.test.ts) |
| Candidate admission (CONF-016, CONF-018) | The verifier admitted the cross-project call at its pinned revision. It rejected stale or undersized spans, type-only bindings, a different receiver, and reassigned function, instance or prototype targets. [Protocol test](../../apps/narys/tests/integration/managed-extraction-protocol.test.ts) · [Compiler checks](../../apps/narys/tests/unit/ontology-evidence-checker.test.ts) |
| Turn and artifact recovery | The real OpenAI TypeScript SDK used a local HTTP substitute. Reopening the reserved session recovered the original root turn without submitting again. The adapter ignored artifacts from the wrong turn or at the wrong path. [Transport test](../../apps/narys/tests/unit/managed-codex-adapter.test.ts) |
| Atomic publication and protected reads | A failing SQLite trigger rolled back the graph, pointer and completion. Replay could not add a second publication. A stale fence, wrong commit, unknown publication and revoked GitHub access were denied by the corresponding checks. Zero admitted findings produced unavailable Components while the same pinned Files remained readable. [SQLite and authorization test](../../apps/narys/tests/integration/repository-inventory.test.ts) |
| Components and Files (CONF-016, CONF-017) | The shared Storybook stories and running application restored keyboard focus on return to a published map. Coverage details stayed within a 390 px viewport and Escape returned focus to the trigger. The unavailable state identified a failed scope and a checked scope with zero findings. The browser test inspected pinned source and reached the same Files after the unavailable result. The application test exercised SQLite and HTTP routes with a disposable OAuth and GitHub boundary. [Browser test](../../apps/narys/tests/browser/managed-repository.spec.ts) · [Storybook states](../../docs/design/prototypes/canvas-storybook/src/ManagedFirstMap.stories.tsx) |

## Scope of verification

The candidate uses the approved federated catalog to select ontologies. Its independent checker presently projects concrete TypeScript call bindings for a supported backend context. Other proposed predicates contribute coverage gaps. The bundle follows bounded relative imports into indexed first-party projects. Workspace package specifiers and configuration aliases remain outside this source-only resolver. Raw SCIP stays local. The publication and browser tests used fixture data for partial and unavailable outcomes.

The bounded workspace property suites passed. Their registered input snapshots precede the managed first-map writer. Manifest synchronization and verification of live GitHub App access revocation remain open.

The first-map candidate uses the opt-in worker settings in [the environment example](../../apps/narys/.env.example). The approved issue keeps manual scoped retry and the consolidated production runtime switch in separate slices.

## Hosted Narys #5 fixture

The adapter ran two GPT-6 Luna sessions against five exact Git blobs from `03a86bc08f0f47f14d0761df2368fad945c8606b`. Each session had a 50-cent limit and disabled sandbox networking. Both turns and artifacts were recovered by their saved session, turn and path. The selection verified against the approved catalog. The first verification of the extraction artifact rejected its coverage rows for unselected modules. The verifier now accepts explicitly blocked, unexamined or inapplicable coverage for a known unselected module. It still rejects an examined row or a semantic claim for an unselected module.

The saved artifact passed offline replay without adding a hosted turn. The verifier resolved the invocation in `runWorkspaceWorkerOnce` to `AnalysisWorker.runDueWork` and retained one supported relationship. The real worker and SQLite writer replayed the same turn from a stored checkpoint and published one partial map at the pinned revision. The replay used a bounded local inventory and did not exercise a live GitHub installation or a complete hosted repository run. [Invocation](https://github.com/matejpalenik/narys/blob/03a86bc08f0f47f14d0761df2368fad945c8606b/apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts#L58) · [Declaration](https://github.com/matejpalenik/narys/blob/03a86bc08f0f47f14d0761df2368fad945c8606b/apps/narys/src/feature/architecture/application/analysis-worker.ts#L73)

| Retained output | SHA-256 |
| --- | --- |
| Hosted selection | `bfe0147efeb829a0504662bfb91b1e8eb86cd286560e2846c0118acbf554f444` |
| Hosted fragment | `25e1fd47976394557d1c777a6c542526e18dfe9f9f90efc2d4607692db7f9c60` |
| Local publication replay | Recorded in the review artifacts. The writer generates publication identifiers with `randomUUID()`. |
