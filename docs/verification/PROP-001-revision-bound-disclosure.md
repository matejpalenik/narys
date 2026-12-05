# PROP-001 Authorized and revision-bound disclosure

[Verification manifest](PROP-001-revision-bound-disclosure.yaml)

## Canonical implementation

The current tests exercise the snapshot, scene and evidence bindings through the canonical inspector. They check independent dependency grants and compare pinned Files before and after a merge. The browser witness replays a previously valid source citation after the viewer's role is revoked. The correspondence and results below describe the historical implementation at its recorded revisions. [Canonical inspector tests](../../apps/narys/tests/unit/sir-workspace-reads.test.ts) · [Browser witness](../../apps/narys/tests/browser/canonical-workspace.spec.ts)

## Property and harm

A protected excerpt belongs to the authorized workspace and the requested scope, claim and commit. In a comparison, it must also match the selected side. A revoked role cannot read an excerpt through a still-valid session. An incorrect disclosure can reveal private source or give a reader evidence from the wrong revision. The property covers the private starting map and merge comparisons in issues [#2](https://github.com/matejpalenik/narys/issues/2) and [#3](https://github.com/matejpalenik/narys/issues/3). [SPEC-004, SPEC-007, SPEC-021 and SPEC-024](../../SPEC.md#3-observable-behavior) · [CONF-002, CONF-014 and CONF-015](../../SPEC.md#4-conformance-cases) · [Approved program design](../epics/v1-first-slice-program-design.md#test-plan)

## Method and correspondence

The Vitest harness exercises real application authorization and persistence against a newly migrated SQLite database. The browser journey uses the built HTTP app with a disposable GitHub boundary and checks the signed-in experience with pinned Flask source.

| Check                                                               | Relevant code                                                                             |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Session and current role before and within the SQLite read snapshot | `WorkspaceQueries.read`, `WorkspaceAccess.authorize` and `BetterAuthWorkspaceAccessStore` |
| Requested workspace and revision isolate the publication            | Workspace view route and `SqliteWorkspaceReadAdapter.read`                                |
| Stored evidence must match the workspace, scope, claim and revision | `SqliteWorkspaceReadAdapter.read` and `WorkspacePersistenceMapperSqlite`                  |
| A comparison response must match its own comparison, side and pin   | `SqliteWorkspaceReadAdapter.read` and `MergeComparisonViewSchema`                         |
| Report an unconfirmed observation without source                    | `SqliteWorkspaceReadAdapter.read` and the browser evidence inspector                      |
| Restrict pinned Files to the authorized workspace and accepted commit | `WorkspaceQueries.read` and `SqliteWorkspaceReadAdapter.readRepositoryAnalysis` |
| Recheck the local role before opening the Files read snapshot | `SqliteWorkspaceReadAdapter.read` |
| Restrict managed Components and observations to the requested publication, run, scope, and commit | `SqliteWorkspaceReadAdapter.readRepositoryAnalysis` and `withObservation` |

For #11, a Files request uses current workspace access and the exact commit accepted at setup. A later branch head cannot select or substitute another inventory. With local role revocation after query authorization, the SQLite read must still deny the request. This is the Files portion of the approved onboarding contract. [SPEC-004, SPEC-024 and SPEC-025](../../SPEC.md#3-observable-behavior) · [#11 baseline](../approvals/managed-extraction-issue-11-baseline.md)

For #12, `WorkspaceQueries.read` applies the same authorization before reading a managed publication. Inside the SQLite snapshot, the adapter rechecks the local grant, selects the requested generation for the initial run and its commit, then checks the observation against the pinned source context. The harness covers the correct excerpt, a wrong commit, an unknown publication ID, repository access denial, and a grant removed before the read snapshot. [#12 baseline](../approvals/managed-extraction-issue-12-baseline.md) · [#12 verification and failing cases](managed-extraction-issue-12-candidate.md#workspace-property-verification)

The managed inspector checks both the invocation and target declaration before returning the observation. The harness changes the target's revision while leaving the invocation intact and expects the observation to be unavailable.

## Results

The correct context returned the expected excerpt. The harness covers all 16 combinations of matching or mismatching workspace, scope, claim and revision. Mismatched stored evidence also returned unavailable. Expired sessions and revoked roles were denied, including a formerly authorized bootstrap maintainer with a warm repository check. The browser journey verified an exact revision-pinned link, checked that the retained excerpt matches the unmodified upstream file, and exercised current access at the HTTP boundary.

Isolated changes that removed the publication revision predicate or current-role rejection caused the targeted property checks to fail. The delivered code passed the unchanged checks. A separate assertion covers revocation between authorization and the SQLite snapshot.

The merge harness reads the stored Flask #4692 counterexample from the selected after revision. It asks for the same claim with the before revision, before side, unknown comparison and unknown scope. Each mismatched request returns unavailable. In a disposable copy with the comparison revision guard removed, the Canvas returned a published view for the wrong revision. The harness detected that mismatch. The independently published later comparison keeps its own two revisions during an earlier gap.

### Live GitHub repository access revocation

On 2026-11-29, the build at `d108e19afca8e37ad52853c21addec5071f8d289` served a private workspace backed by a synthetic GitHub repository. The worker published `src/counter.ts` line 2 at revision `d8cf56893e4d1315fdc9e7129adc29a28133a9fb`. The run supplied a fixed proposal. Narys fetched the pinned source, checked the call, and stored the excerpt through its normal publication path.

The viewer opened the map and the pinned excerpt in Safari Private. The repository owner removed the viewer's GitHub access. The same Safari tab showed **Architecture map unavailable** and still offered **Sign out**. The local Viewer role and session remained active. The server returned `404` from the workspace summary and the direct observation request. The observation response contained only `{"error":"unavailable"}`.

Denial was observed after the last successful GitHub access check had expired. The exact time from GitHub removal to the first denial was not recorded. This rehearsal covers the live repository-access removal case in CONF-015 and the protected-access portion of epic #1 AC-05. [Epic #1](https://github.com/matejpalenik/narys/issues/1)

## Limits and maintenance

Configured onboarding checks the sealed project assignment before staged source disclosure and independent admission. The local harness rejects a manifest whose source commit differs from the accepted run, even when its project membership and source paths match. Removing that revision check in a disposable copy made the same request pass. [Configured onboarding evidence](managed-extraction-issue-12-configured-onboarding.md#failing-witnesses)

These are bounded empirical checks of private starting maps, comparisons, managed first-map generations, and pinned Files in SQLite. The automated checks substitute the GitHub network boundary. The live rehearsal above covers an earlier map and excerpt route. Live GitHub App access revocation before hosted submission is a separate #12 acceptance case. [#11 local results and failing cases](managed-extraction-issue-11-property-verification.md)
