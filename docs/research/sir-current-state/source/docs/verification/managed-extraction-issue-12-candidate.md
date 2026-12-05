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

The [workspace property verification](#workspace-property-verification) synchronizes all three manifests with the managed first-map paths. Live GitHub App access revocation before hosted submission remains open.

The first-map candidate uses the opt-in worker settings in [the environment example](../../apps/narys/.env.example). The approved issue keeps manual scoped retry and the consolidated production runtime switch in separate slices.

## Workspace property verification

The checked inputs are at `f685ec030d5968747f0afcd81e6832d768de6ae0`. That revision adds verification coverage to the PR #16 repair at `d5d9af9cd0481486ee1e8bdb10661833482ce85f`. The PR base is `ec255966244f09085823335bb1fbf799fa85cb96` and the approved #12 baseline is `0ce4779a7d9c`. The approved property statements, existing bounds, and existing assumptions retain their scope.

| Property | Outcome | Checked behavior |
|---|---|---|
| [PROP-001](PROP-001-revision-bound-disclosure.yaml) | Synchronized | Managed Components and source evidence use the requested publication and pinned commit. Wrong commits, unknown publication IDs, and revoked access are denied. The SQLite snapshot rechecks the local grant. |
| [PROP-002](PROP-002-atomic-publication.yaml) | Synchronized | An abort at extraction completion leaves no generation or evidence and preserves the workspace version, pointer, and extraction checkpoint. Files stay ready. Retry commits a single generation and replay leaves it intact. Stale fences and versions are rejected. |
| [PROP-003](PROP-003-contiguous-map-advancement.yaml) | Synchronized | A valid initial extraction lease cannot replace an existing map pointer. The existing merge harness and bounded model also retain the displayed revision across an unresolved interval. |

### Deliberate failure checks

Run each case against a disposable copy of the checked source and a fresh fixture database. Run the focused case before the change, make only the named change, and rerun. Restore the source and rerun again. All seven cases passed before and after the change and failed at the intended assertion with the change in place. The managed cases use `repository-inventory.test.ts` with `-t 'pins repository and branch'`.

| Case | Change in the disposable copy | Observed failure |
|---|---|---|
| PROP-001 managed revision | In `SqliteWorkspaceReadAdapter.readRepositoryAnalysis`, remove `target.commit !== run.commit` from the requested publication guard. | A wrong-commit observation returned a workspace response instead of denial. The excerpt guard still withheld the source. |
| PROP-001 managed role | In `SqliteWorkspaceReadAdapter.read`, let observation requests bypass the local grant recheck. | The fixture received the pinned excerpt after its grant was removed between query authorization and the snapshot. |
| PROP-002 transaction | In `SqliteExtractionStore.publish`, call the transaction body directly with the database connection. | The completion trigger aborted, and the staged generation and its excerpt remained in SQLite. |
| PROP-002 fence | Remove the `repositoryExtraction.leaseToken` predicate from `SqliteExtractionStore.active`. | A stale extraction fence published. |
| PROP-003 first-map pointer | Remove `isNull(architectureWorkspace.currentRevision)` from the workspace binding in `SqliteExtractionStore.publish`. | The writer reported a successful initial publication while a pointer to another revision already existed. |
| PROP-003 merge writer | In `SqliteMergePublicationWriter.advanceCoherentMap`, remove `this.hasUnresolvedInterior(tx, next)`. Run `merge-publication.test.ts` with `-t 'does not use a complete coarse comparison'`. | The displayed map advanced from A to C while A → B was still unresolved. |
| PROP-003 bounded model | In `merge-continuity-model.test.ts`, change the default of `requireContiguous` to `false`. Run with `-t 'preserves the last covered map'`. | The invariant failed when a later independent comparison arrived after an earlier failure. |

The [workspace property command](../../.agents/skills/verify-workspace-properties/SKILL.md) used Vitest 5.1.2 and Node 26.10.0. The regular run passed 35 cases and skipped the opt-in SCIP case. The run with the isolated SCIP toolchain passed all 36 cases. The bounded model still enumerates 19,607 sequences. The fixtures use temporary, migrated SQLite databases. The disclosure tests control GitHub access responses, and the late-write test sets a competing pointer directly to isolate the writer guard. This covers a selected ordering of effects. Live GitHub App revocation and hosted onboarding through the normal application path remain separate acceptance checks.

Each manifest passed validation against the [version 1 schema](../../.agents/skills/create-formal-verification/references/property.schema.json). To reproduce the input digest, hash the raw output of `git ls-tree -r <last_synchronized> -- <coverage.dependencies>` with SHA-256. Pass the dependency entries as literal paths. PROP-001 and PROP-002 each cover 201 tree entries. PROP-003 covers 185. The manifests contain the checked hashes. The evidence commit carries the same covered inputs forward.

## Hosted Narys #5 fixture

The adapter ran two GPT-6 Luna sessions against five exact Git blobs from `03a86bc08f0f47f14d0761df2368fad945c8606b`. Each session had a 50-cent limit and disabled sandbox networking. Both turns and artifacts were recovered by their saved session, turn and path. The selection verified against the approved catalog. The first verification of the extraction artifact rejected its coverage rows for unselected modules. The verifier now accepts explicitly blocked, unexamined or inapplicable coverage for a known unselected module. It still rejects an examined row or a semantic claim for an unselected module.

The saved artifact passed offline replay without adding a hosted turn. The verifier resolved the invocation in `runWorkspaceWorkerOnce` to `AnalysisWorker.runDueWork` and retained one supported relationship. The real worker and SQLite writer replayed the same turn from a stored checkpoint and published one partial map at the pinned revision. The replay used a bounded local inventory and did not exercise a live GitHub installation or a complete hosted repository run. [Invocation](https://github.com/matejpalenik/narys/blob/03a86bc08f0f47f14d0761df2368fad945c8606b/apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts#L58) · [Declaration](https://github.com/matejpalenik/narys/blob/03a86bc08f0f47f14d0761df2368fad945c8606b/apps/narys/src/feature/architecture/application/analysis-worker.ts#L73)

| Retained output | SHA-256 |
| --- | --- |
| Hosted selection | `bfe0147efeb829a0504662bfb91b1e8eb86cd286560e2846c0118acbf554f444` |
| Hosted fragment | `25e1fd47976394557d1c777a6c542526e18dfe9f9f90efc2d4607692db7f9c60` |
| Local publication replay | Recorded in the review artifacts. The writer generates publication identifiers with `randomUUID()`. |

## Independent repair candidate

The checked source is `a24cd4a6dd3378044aad99dc88ad895163551dd0` against base
`ec255966244f09085823335bb1fbf799fa85cb96` and approved baseline `0ce4779a7d9c`.
The property manifests include the Vitest configuration used to run their harnesses.

| Property | Evidence on the repaired source |
|---|---|
| [PROP-001](PROP-001-revision-bound-disclosure.yaml) | A relationship exposed both excerpts at the accepted commit. A wrong target revision denied disclosure. A shared node returned its excerpt through its canonical scope and denied a read through the relationship's scope. |
| [PROP-002](PROP-002-atomic-publication.yaml) | Setup replay after publication retained the original map and Files pin. A schema 0011 upgrade retained a started attempt's session and turn receipts and prevented a second execution under an obsolete compiler assignment. Unstarted affected index work requeued at the same pin. |
| [PROP-003](PROP-003-contiguous-map-advancement.yaml) | The bounded model and SQLite checks preserved the current map across a gap and refused to replace an existing map with a first-map attempt. |

Nine isolated checks passed before and after the deliberate change and detected it while
present. The witnesses covered an incorrect revision, cached role after revocation, an
unfenced or interrupted publication, replacement of an existing first-map pointer, SQLite
and model gap handling, an incorrect relationship target revision, and setup reading only
legacy publications. The manifests passed schema validation and matched 205 Git tree entries
for PROP-001 and PROP-002 and 189 for PROP-003.

The local candidate passed 36 unit and 85 integration tests with isolated SCIP enabled.
Source admission withheld method bindings when an exported instance or runtime namespace
could change the target. A concurrent upload regression preserved the provider's longest
retry delay across the batch.
Three Chromium scenarios passed against the built app. Storybook displayed both pinned
relationship excerpts at 1280 and 390 CSS pixels. The saved Narys #5 artifact replayed into
one partial SQLite map without new hosted work. A separate local preflight inventoried all 841
entries at that pin and verified that the application scope includes the two proof files.
Live hosted onboarding and live GitHub App access revocation remain acceptance checks.

## Exact repository authorization repair

The supervised repair source is `d5d0c4337d1037ef7cccd0af6514c4d1d8eb2ab1` under
baseline `0ce4779a7d9c`. The worker now accepts a fresh installation token only when
GitHub confirms current Contents access and returns exactly the assigned repository's
full name. A failed refresh clears cached authorization.

The managed adapter test uses the real token parser and records outbound calls with a
local transport fixture. At the previous revision, responses for a same-named repository
under another owner or an unspecified scope allowed source uploads. With the repair,
both cases yield zero source uploads and zero root submissions. An unexpectedly broad
scope, missing Contents permission, expired token, and revoked grant also fail closed.
GitHub's capitalization of a verified full name still allows the expected upload and
one submission. [Test](../../apps/narys/tests/unit/managed-codex-adapter.test.ts) ·
[GitHub installation token response](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app#generating-an-installation-access-token)

The corrected property command includes the migration suite and its saved-receipt
control. The scoped property command passed 43 tests with isolated SCIP. All nine
recorded failure checks detected the intended violations. The property guarantees
are unchanged. The local build, 42 unit tests, 85 integration tests, and three Chromium
scenarios passed. The transport fixture makes no live GitHub or hosted requests.

## Repository exclusions and resumable source staging

The checked source is `c73287c67166c6f224af026900fc286b692c92c6` under baseline `0ce4779a7d9c`.
The isolated SCIP fixture excluded the Storybook project and a matching generated file,
kept a file restored by a negated pattern, and resolved the existing first-party symbol.
Chromium displayed the exclusion and opened the excluded file at the accepted commit.

The managed transport fixture staged 143 inputs over multiple worker calls. Each confirmed
file uploaded once, and one root turn was submitted after staging completed. A concurrent
batch preserved its successful upload and honored the longest provider retry delay.
The worker advanced a second scope while the first waited, and SQLite retained the
staging checkpoint across leases. The 110-second worker tick and 15-minute scope deadline apply.

The integration suite passed 86 tests with isolated SCIP, including all 44 scoped property
cases. The unit suite passed 44 tests, and Chromium passed three cases. One isolated guard removal per
property detected a wrong revision (PROP-001), stale publication fence (PROP-002), and
replacement of an existing first-map pointer (PROP-003). The restored candidate passed.
The hosted transport fixture made no live provider calls. Live onboarding of a pin containing
`.narysignore` remains unverified.

## Scoped call candidates and extraction instructions

The tested implementation is `416fa003d2a44af3c1b3f1878131a482c5a7646d` under baseline
`0ce4779a7d9c`. The hosted run analyzed Narys source at `7fe6ce8507756c51f1b15113a30e86de2575aa6a`.

- The saved fragment `cd4a7a71685a091ca700ed755752775a151b1856fcf763b960eb36f748e78518`
  still failed admission. Changing only the two unselected modules' coverage statuses in a
  diagnostic copy yielded zero admitted relationships.
- The historical Narys #5 artifact still verified the call from `runWorkspaceWorkerOnce` to
  `AnalysisWorker.runDueWork`. A synthetic fragment built from the repaired call candidates
  verified `runWorkspaceWorkerOnce` calling `RepositoryAnalysis.runDueWork` at `7fe6ce8` with
  both pinned excerpts. This was an offline control using the unchanged admission rules.
- All 44 unit tests and 86 integration tests passed with isolated SCIP. Type checking, lint,
  formatting, dependency checks and the production build passed. In a disposable checkout,
  the property harnesses detected one deliberate violation each for PROP-001, PROP-002 and
  PROP-003. The restored candidate passed.
- The live app matched all 1,546 tracked entries to Git. The 185 Storybook paths stayed in
  Files. The app reported the exclusion and Storybook had no managed attempt. The worker
  staged 144 inputs and GPT-6 Luna completed the selection turn. Narys rejected the saved
  selection `9935cabb091f1dc89af2d767fede58a08c8f46065fc34852f1a774fefea7c5fa` because
  four evidence spans exceeded the verifier's limit of 26 lines. A read-only diagnostic
  replay accepted the selection after shortening those spans. The hosted run ended before
  extraction, and the app showed the unavailable state. Live publication remains unverified.

## Configured project imports and selection evidence

The supervised local repair at `060f58cad2902367237f4792fdf920b0115df94d` started from
`d851c353152d` under baseline `0ce4779a7d9c` and approved ticket `c355c0addb88`.

- Both regression assertions failed on the original code. The pinned compiler could resolve a
  same-project import outside the config's initial file list, but staging omitted the file.
  The staged selection request omitted the evidence limits.
- At fixture pin `f3bf93db8ee1232ce5c7238fbad3abb454c1c538`, the repair staged both
  `route.ts` and `worker.ts` with their compiler link. The existing `missing-build-context`
  index coverage still appeared. Ignored and unrelated source stayed outside staging.
  Shared compiler context from outside the configured project remained local. The policy
  fixtures retained the complete Files inventory and the original project assignments after
  the branch policies changed. [Regression harness](../../apps/narys/tests/integration/managed-extraction-protocol.test.ts)
- The staged selection request gives the existing 26-line and 4,500-character limits.
  The verifier accepted the 26-line control and rejected the 27-line control. Offline replay
  rejected the unchanged hosted selection above and accepted the diagnostic copy with
  shortened spans. No hosted extraction or publication was exercised during the repair.
- All 140 unit and integration tests passed with the pinned SCIP toolchain. The 66-project
  SQLite recovery check drained 132 turns through the local recorder and published once.
  The production build and three Chromium cases passed, along with type checking, lint,
  dependency boundaries, and formatting.
- The six property harness files passed 55 tests. In disposable copies, removing the
  run-identity check allowed wrong-pin staging, removing the running-scope gate permitted
  premature publication, and removing the existing-pointer guard permitted replacement of
  an existing map. Each corresponding test failed. The unchanged snapshot passed.
  [PROP-001](PROP-001-revision-bound-disclosure.yaml) · [PROP-002](PROP-002-atomic-publication.yaml) · [PROP-003](PROP-003-contiguous-map-advancement.yaml)

## Single-session coverage and canvas drill-down

The checked source is `17326550ffe38f23b8f0b5bd97c97f2474d7ac6d`, based on `b4001f5a13cc486a67914ffd8833f75b2eb69ed8`. The repair follows [design `fe5b4f5a769e`](../approvals/managed-extraction-issue-12-design-fe5b4f5a769e.snapshot) and [ticket `246f7557c2e0`](../approvals/managed-extraction-issue-12-ticket-246f7557c2e0.snapshot) under baseline `0ce4779a7d9c`.

### Saved run and recorder evidence

Read the artifacts from run `5bfa090e-b384-4882-b57d-144650a4482e` at `b4001f5a13cc`. The original fragment `a67a54ccfb627aa062ff66fd850df9f4cb30da75cac48bdd10ab688499d19d4f` reported 32 examined, 46 not applicable and 202 partial regions. Its checked record digest remains `62353db7e317a3f81f066984c078c94c832fecad742c3124839303627c03d687`. The repaired admission replays the same 18 accepted claim IDs, keeps those exact 202 regions pending, and prepares one continuation for the recorded session. The sorted pending path digest is `429e274276503b44baf9cccb888148d11f1e8ae669e6bfde02eb71ee01c55ba1`. The replay reads the original database and receipts in read-only mode.

The local worker recorders use disposable SQLite databases. They check exact pending seeds and accepted claim pages, one healthy session, source upload acknowledgment recovery, duplicate and foreign results, no publication while work remains pending, and one sealed map after the terminal outcome. The pinned Narys recorder publishes a typed column from a continuation that reuses the already checked storage handoff. It also checks the registered migration and pinned excerpts. The 66-project recovery retains the existing scheduling bound and exact region ownership. The separate Fastify source control verifies the registered route and bound SQLite transaction, with wrong listener, wrong handle and wrong job-phase counterexamples. A single non-Narys recorder covering the entire browser, auth, worker and registered DDL chain remains open.

The previous pinned replay at `0c4ec008b730` reproduces the four saved graph digests and nine supported relationships. Its saved pending counts were 132, 123, 120 and 120. The repaired verifier also keeps the previously flattened partial regions actionable and reports 162, 129, 123 and 120 continuation paths. The endpoint-role diagnostic admits **Inventories**, **Publishes** and **Connects to** from the unchanged cited spans when the endpoint links name the checked roles.

### Shared canvas and authorized read

Built the app with `pnpm --filter @narys/app exec next build --webpack` and rendered Full Repository in Storybook. The browser checks compare the same rich paged fixture in Storybook and through the signed-in app's authorized SQLite reads at 1440 × 900 and 390 × 844. They exercise expanded backend, worker and SQLite paths, delayed child loading, deepest visible endpoints, both pinned excerpts, inline navigation and return focus, viewport preservation, and a denied foreign publication. The fixture is test input. The CONF-026 live map and the owner's GitHub App revocation check remain deferred.

### Property witnesses

Run the registered Vitest commands on the intact source first. Apply each mutation separately to an archive of that same commit, then run the focused case in its own SQLite database. Each mutated case exits with status 1 at the assertion shown below.

| Property | Mutation and observed failure | Focused case |
| --- | --- | --- |
| PROP-001 | Remove the exact `context.pending` comparison from `ExtractionBundle.readWorkContext`. A request with recomputed digests and a foreign seed path reaches the downstream source-bundle fence. The recorder fails its assertion that the earlier assignment check rejects it. | `managed-extraction-protocol.test.ts`, `same-session project continuation` |
| PROP-002 | Omit `continuedInvestigations` from `RepositoryExtraction.advanceAttempt`. After saving the receipt, the expected `services/api/src/orders.ts` continuation is absent and the restart assertion fails. | `managed-extraction-protocol.test.ts`, `same-session project continuation` |
| PROP-003 | Remove the empty-current-revision predicate from `SqliteExtractionStore.workspaceBinding`. An initial extraction can advance the existing map pointer, and the expected rejection fails. | `repository-inventory.test.ts`, `pins repository and branch` |

Use the manifest commands and the trusted local SCIP runner for the intact cases. The property guarantees and the continuity model bounds carry forward. [PROP-001](PROP-001-revision-bound-disclosure.yaml) · [PROP-002](PROP-002-atomic-publication.yaml) · [PROP-003](PROP-003-contiguous-map-advancement.yaml)

The committed source passes 158 integration tests with the opt-in pinned SCIP cases, two Full Repository Storybook cases, and five app browser cases. The app ran on Node.js 26.10.0 and used Node.js 22.19.0 for the isolated SCIP tool. The source commit also passes lint, formatting, TypeScript, dependency boundaries, and the webpack build. The source-based property checks apply to the pinned fixtures and the exercised recovery transitions.
