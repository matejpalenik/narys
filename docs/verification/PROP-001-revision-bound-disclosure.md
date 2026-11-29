# PROP-001 Authorized and revision-bound disclosure

[Verification manifest](PROP-001-revision-bound-disclosure.yaml)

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

## Results

The correct context returned the expected excerpt. The harness covers all 16 combinations of matching or mismatching workspace, scope, claim and revision. Mismatched stored evidence also returned unavailable. Expired sessions and revoked roles were denied, including a formerly authorized bootstrap maintainer with a warm repository check. The browser journey verified an exact revision-pinned link, checked that the retained excerpt matches the unmodified upstream file, and exercised current access at the HTTP boundary.

Isolated changes that removed the publication revision predicate or current-role rejection caused the targeted property checks to fail. The delivered code passed the unchanged checks. A separate assertion covers revocation between authorization and the SQLite snapshot.

The merge harness reads the stored Flask #4692 counterexample from the selected after revision. It asks for the same claim with the before revision, before side, unknown comparison and unknown scope. Each mismatched request returns unavailable. In a disposable copy with the comparison revision guard removed, the Canvas returned a published view for the wrong revision. The harness detected that mismatch. The independently published later comparison keeps its own two revisions during an earlier gap.

### Live GitHub repository access revocation

On 2026-11-29, the build at `d108e19afca8e37ad52853c21addec5071f8d289` served a private workspace backed by a synthetic GitHub repository. The worker published `src/counter.ts` line 2 at revision `d8cf56893e4d1315fdc9e7129adc29a28133a9fb`. The run supplied a fixed proposal. Narys fetched the pinned source, checked the call, and stored the excerpt through its normal publication path.

The viewer opened the map and the pinned excerpt in Safari Private. The repository owner removed the viewer's GitHub access. The same Safari tab showed **Architecture map unavailable** and still offered **Sign out**. The local Viewer role and session remained active. The server returned `404` from the workspace summary and the direct observation request. The observation response contained only `{"error":"unavailable"}`.

Denial was observed after the last successful GitHub access check had expired. The exact time from GitHub removal to the first denial was not recorded. This rehearsal covers the live repository-access removal case in CONF-015 and the protected-access portion of epic #1 AC-05. [Epic #1](https://github.com/matejpalenik/narys/issues/1)

## Limits and maintenance

These are bounded empirical checks of private starting maps and comparisons in SQLite. The automated browser check substitutes the GitHub network boundary. Revisit the property if public publication or another evidence reader or writer enters scope.
