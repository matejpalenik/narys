# Verified Narys projection handoff

The examples use the sealed snapshot `urn:narys:sir:snapshot:999587c4e97bc39cfda45a58ec55b5ab8f5f8a6040f4f9900ed195ce3135e2dd` from Git revision `84f4d3eb95254e53902496a1d6b0a66125e66f71`. All requests use projection and inspector version `0.1.0-draft.2`. The workspace grant and scene request are checked before disclosing source. [Evaluation record](EVALUATION.md#mapped-publication-evidence)

| View                      | Verified selection                                                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| System architecture       | `Narys private architecture workspace` shows the admitted onboarding and integration review responsibilities and the `repository_analysis_run` resource.                                                |
| Component capabilities    | `Repository onboarding and analysis admission` shows `Configure a repository or repository area` and `Build a revision-bound architecture map`.                                                         |
| Capability implementation | `Configure a repository or repository area` links to `configure`, `configureBranch`, and `saveConfiguration` through their admitted implementation associations.                                        |
| Workflow                  | `Build the first map for a selected repository branch` shows eight witnessed transitions from the setup entry to `ExtractionAdmission.check`, including two qualified static handoffs.                  |
| Computational occurrence  | Following `Authorize and pin the selected branch` reaches the same `configureBranch` callable as the capability view. Its body contains the writer invocation at `workspace-commands.ts` lines 160–164. |

The workflow inspector identifies the same mediator `repository_analysis_run` in both handoffs. Each carries the keys `commit`, `id`, and `workspace_id` and its own claim and dispatch sites. Both claims returned verified excerpts from `repository-analysis-store-sqlite.ts` lines 70–78 and `extraction-store-sqlite.ts` lines 102–138. The verifier invocation returned its source at `repository-analysis.ts` line 704 with the worker's concrete binding. The branch-pin invocation returned its separate citation at `workspace-commands.ts` lines 160–164. The workflow retains an unconnected publication step because the original finding did not establish the later checkpoint handoff.

The branch workflow overview reports partial semantic coverage and shows the gap for the proposed local transition to publication. Its evidence names the exact source spans behind the attempted claim. The first excerpt verifies, and the same citation is rejected when selected from the area workflow. Large gap lists remain available through the inspector's paged `subjects` section, including the reason and record ID for each gap.

The `Analyze a selected repository area` workflow has four verified transitions from setup to atomic publication. Its handoff inspector returns `analysis_job` and the correlation keys `id`, `path`, `repository_id`, `revision`, and `workspace_id`. The source section verified the conditional claim at `job-store-sqlite.ts` lines 34–55. The final invocation edge carries the concrete writer binding and verified call at `analysis-worker.ts` lines 130–134. The replay produced six protected graphs across the five levels and 15 inspector responses. Both unauthorized workspace and repository access were denied. [Selected-area evidence](EVALUATION.md#selected-area-onboarding)

A separate protected scene and inspection reopen `protocol.readFragment` at `mapping-composition-sqlite.ts:115`. The contextless inspector lists the protocol declaration. The sealed SIR also retains `ExtractionAdmission.readFragment` as the implementation in the worker's application context.

The separately sealed receipt probe used supplied anchors from `84f4d3e`. Its protected workflow scene has two steps and one qualified handoff with three condition citations. The inspector reopens the receipt insert, ordered selection, lease check and fragment persistence from their pinned source. Requests for another workspace or repository were denied. [Mapped publication evidence](EVALUATION.md#mapped-publication-evidence)

The guarded-callback replay reopened the lease-check edge into `apply(tx)` from the same sealed revision and verified the pinned excerpt at line 170. The protected body shows the false branch of `!this.current(tx, lease)`. The contextless inspector presents the written invocation with unresolved target selection. The sealed SIR retains the publication binding under its exact caller context. Both workspace and repository authorization denials passed. [Guarded callback evidence](EVALUATION.md#guarded-publication-callback)

The separately sealed terminal-cursor probe projects two workflow steps and one inferred handoff with eight condition citations. Its protected inspector verified ten excerpts from `mapping-composition-sqlite.ts`, including the cursor read, the lease check, the callback invocation, the upsert, lease release, the terminal phase, the publication checks and the insert. It denied both cross-workspace and cross-repository requests. The probe used supplied anchors against the pinned source. [Terminal cursor evidence](EVALUATION.md#persisted-publication-cursor)

The sealed composition probe projects six distinct steps and five handoffs from grouping through publication. The protected inspector reopened 25 excerpts for the five phase changes, including each produced value, the receiving case and its effect, the common cursor read, and the lease check. The referenced callable opened through the workflow step's exact route witness. The same request with an empty route was rejected. Cross-workspace and cross-repository requests were denied. [Composition phase evidence](EVALUATION.md#composition-phase-progression)

The probe with the delegated join phase projects eight steps and seven handoffs. The protected inspector reopened 35 excerpts and showed the nine condition citations on each of the two early handoffs. The workflow reference opened the `advanceJoin` body with the exact witness. The API rejected the same destination with an empty route and denied both cross-workspace and cross-repository access. [Receipt and join evidence](EVALUATION.md#receipt-exhaustion-and-join-dispatch)

The receipt-to-publication probe projects ten steps and ten transitions. The loop back to receipt application and the exit to join preparation carry the same qualified resumption witness. The protected inspector reopened 47 excerpts across nine witnesses, including the saved project and ordinal, the strictly ordered read, and the lease release. The exact route opened the `advanceJoin` body. The empty route and requests from another workspace or repository were denied. [Receipt cursor evidence](EVALUATION.md#receipt-cursor-resumption)

## Direct checkpoint resumption

The local seal `fe672ade` projects `Resume a saved scope` as three steps. The first edge is a qualified handoff with five condition citations and the correlation keys `commit`, `id`, and `workspace_id`. The second edge is the exact invocation of `stageOrPublish`. The protected inspector verified five excerpts covering the scope update, later lease, worker dispatch, checkpoint save call, and publication call.

The final step opened `stageOrPublish` with its exact route witness. The API rejected the same destination with the handoff witness in place of the step's witness. It denied handoff evidence from the unrelated invocation edge, a different workspace, and a different repository. [Direct checkpoint evidence](EVALUATION.md#direct-checkpoint-continuation) · [Disclosure verification](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-001-revision-bound-disclosure.md)

## Compiled invocation evidence

The compiled invocation probe projects two workflow steps and one invocation edge. The protected inspector returned both corroborated assertions with their compiler and finding provenance. Each finding citation reopened the pinned `this.advanceAttempt(...)` occurrence. A request from a different workspace was denied. [Qualified invocation evidence](EVALUATION.md#qualified-invocation-findings)

## Implementation meaning on Narys

The separately sealed probe `cf7d74f3` opens `Select the next due scope` from its governing branch in both the detailed graph and the budget fallback. The branch inspector returns the group's admitted purpose and verifies its local support. The summary contains the original `this.runnable(pending)` and `runnable.find(...)` occurrences in source order. The latter remains an invocation and its inspector reopens the interpretation at `repository-analysis.ts:293`. [Binding and source evidence](EVALUATION.md#protected-implementation-meaning-replay)

The `this.runnable` member follows the existing compiler binding to a nine-node callable body. The route carries both the summary membership and the call binding. The same request with an empty route fails. The inspector denied the group citation in the unrelated branch and denied the interpretation from another workspace or repository. The protected replay used supplied source anchors on the pinned Narys revision. [Disclosure verification](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-001-revision-bound-disclosure.md)

## Registered setup operation

The protected capability view for the checked Next.js application exposes `POST /api/workspaces/{workspaceId}/setup`. Its implementation action opens the existing `POST` callable. The body request with that route returned 107 nodes. The protected inspector reopened the exact method token from the route file and denied requests from a different workspace or repository. These requests used the seal from the retained-receipt replay. [Route registration evidence](EVALUATION.md#nextjs-route-registrations)

## TaskBoard browser request

The sealed TaskBoard workflow shows a qualified `request` edge from `createTask` to the registered POST handler. Its inspector identifies the canonical receiver assessment and the title guard. Opening evidence on the receiver assessment verified four excerpts covering the rendered component, the form submit, the `fetch` and the receiving export. The inspector rejected that citation when requested from the PATCH invocation edge, another workspace or another repository. [Source replay](EVALUATION.md#browser-request-workflow)

## Narys browser setup

The retained-receipt seal `6f74c490` opened all five exploration levels from a single verified SQLite restore. The capability and workflow routes identified the same `configureBranch` callable. The handoff inspector reopened the pinned claim at `repository-analysis-store-sqlite.ts:70` and denied a different workspace. The setup capability opened the registered handler's 107-node body and exact `POST` token. Both workspace and repository denials passed for that token. [Narys browser setup replay](EVALUATION.md#narys-browser-setup)

The separately sealed probe `2fec79aa` projected the supplied setup workflow as two steps joined by a qualified request. The inspector returned the canonical receiver and both guards. Eleven excerpts verified the selected page, both child outlets, the form event, the supplied callback, the mutation call and option, the dependency declaration, the client call, the fetch and the receiving export. The API denied access from another workspace or repository. It also rejected the receiver citation when the selection was the handler's capability node. [Source replay and guards](EVALUATION.md#narys-browser-setup)

## Standard SQLite reader on the hosted seal

The standard `SqliteSirStore` and `SirWorkspaceReads` opened six scenes across the five levels from hosted seal `urn:narys:sir:snapshot:6e6159330ec6a2193eca884305e1a13f4893aa30371ea1b805da00d2a6df7868`. A follow-reference route resolved the same `configureBranch` callable as the capability implementation view. A qualified handoff inspection reopened the verified claim excerpt starting at `repository-analysis-store-sqlite.ts:70`. A request from a different workspace was denied.

| Read | Elapsed |
| --- | ---: |
| Architecture | 30.7 s |
| Capabilities | 28.6 s |
| Implementations | 29.7 s |
| Workflow index | 28.3 s |
| Branch workflow | 29.2 s |
| Callable body | 29.6 s |
| Handoff overview | 32.6 s |
| Handoff evidence | 35.0 s |
| Exact source excerpt | 34.9 s |

These baseline timings use a disposable copy of the complete SQLite seal with Node's default heap. The process reached 5,457 MiB resident memory. Another process was replaying publication during this measurement. The timings cover the protected read service and local Git source retrieval. Each baseline request reconstructed the full snapshot, validated its stored schema and verified its digest. [SQLite read path](../../../packages/workspace/src/feature/semantic-model/infrastructure/persistence/sqlite-sir-rows.ts#L92)

A separate instrumented SQLite load took 27.2 seconds for 190,637 records and 1,139,058 provenance facts. Of that time, 11.8 seconds reconstructed provenance, 9.8 seconds validated the stored contract and 3.8 seconds verified the digest. The probe used the original read behavior and measured its method calls.

## Reusing verified snapshots

The SQLite store keeps one frozen, verified snapshot per store instance. Each read still selects the active or caller-pinned seal within the requested workspace. SQLite change tracking invalidates reuse after another connection commits, after a local schema change, or after a local write outside the confirmed scene inserts. A concurrent change during a cache hit forces a fresh verified read. The publication transaction independently restores and verifies the stored bytes before sealing. [Store implementation](../../../packages/workspace/src/feature/semantic-model/infrastructure/persistence/sqlite-sir-store.ts) · [SQLite data version](https://www.sqlite.org/pragma.html#pragma_data_version) · [SQLite local changes](https://www.sqlite.org/c3ref/total_changes.html)

The replay on the same hosted seal performed one full restore for six scenes and three inspector requests. It verified the same pinned claim excerpt and denied a different workspace. The first architecture scene took 22.7 seconds. Later projections took 0.46–0.60 seconds. Inspector requests took 3.2–3.7 seconds. The process reached 5,238 MiB resident memory. These are local timings. A reader that starts cold or observes a database change pays the full restore cost again. [Publication and invalidation tests](../../../apps/narys/tests/integration/sir-sqlite-publication.test.ts)

## Production HTTP replay

The default Turbopack build served retained seal `6f74c490` for Git revision `84f4d3e` through the normal projection, inspector, and Files routes. A disposable SQLite copy held the original sealed graph and its verified inventory. The sign-in used the real application callback with fixture OAuth responses. The fixture supplied exact source bytes from local Git.

Six protected scenes covered the five exploration levels. The capability implementation and workflow routes both reached the same `configureBranch` record. The invocation inspector reopened the exact `saveConfiguration` call at `workspace-commands.ts:160–164`. The handoff inspector reopened the lease claim at `repository-analysis-store-sqlite.ts:70` and returned the correlation keys `commit`, `id`, and `workspace_id`. Reopening the pinned architecture returned the same scene ID, and the original workflow citation returned the same excerpt.

The recorded inventory matched the pinned Git tree's paths, modes, and object IDs. Traversing 301 Files pages returned the exact 1,822 paths and modes, including 297 directories. Signed-out requests and requests made after the viewer's role was revoked returned `404`. The latter covered projections, Files, comparisons, and the previously valid source citation. The routes returned `Cache-Control: private, no-store`. [Disclosure verification](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-001-revision-bound-disclosure.md)

The first architecture HTTP request took 18.4 seconds in the recorded replay. The remaining projection requests took 0.46–0.62 seconds. Inspector requests took 3.3–3.8 seconds. These timings describe one local production server with a disposable copy of the retained seal.

The production server also opened the later seal `8f521512` through all five levels. The protected inspector selected the inventory-run handoff by its exact workflow steps. It returned the durable-work coverage and verified the pinned claim at `repository-analysis-store-sqlite.ts:70` on both reads. Pinned Files returned all 1,822 tracked entries in 301 requests. All four protected requests returned `404` after role revocation. [Specialist coverage replay](EVALUATION.md#specialist-coverage-in-the-sealed-replay)

## Reproduce the views

1. For a workspace authorized to read the sealed revision, open `GET /api/workspaces/{workspaceId}/projection`. Use its snapshot ID and policy pins in every subsequent request.
2. Select the onboarding component and request the `capabilities` lens through `POST /api/workspaces/{workspaceId}/projection`. Use the selected component's membership witness in the route. Open the configuration operation with its `implementations` action.
3. Open the system's `workflow` action and then the branch workflow. Follow the branch pin step's `follow-reference` action with its exact `supportIds` to the canonical callable body.
4. Submit the handoff edge selection and its returned scene ID to `POST /api/workspaces/{workspaceId}/inspector`. In `overview`, read the handoff details under `detail.progression`. To read an excerpt, request `evidence` using the handoff witness as the record citation, then request `source` using an evidence ID returned for that citation.
5. To inspect selected-area publication, open `Analyze a selected repository area` from the same system workflow listing. Inspect the `analysis_job` edge and the final invocation edge using that workflow's scene ID.
6. To inspect the withheld branch transition, select the branch workflow definition node in its scene. Use the `gapId` from Overview as the record citation for Evidence. The cited `repository-analysis.ts` location reopens through Source. When the Overview lists a view filter, open Subjects and follow its next offsets to list all gap records.

## Browser integration

The saved protected architecture scene for the original hosted extraction offered capability, structure, workflow, and inline expansion actions. Passing that scene through `WorkspaceProjectionProvider.actions` returned only capability actions. The provider returned zero actions for the composition workflow scene, whose six steps carry server-issued references to the shared handler. The relationship inspector response supplies progression citations under `detail.progression`.

- `WorkspaceProjectionProvider.actions` filters inline actions and every lens except `behaviour` and `capabilities`. It builds the destination with an empty route. Consume the typed Structure, Workflow, Implementations, Body, and Summary actions. For a `follow-reference` destination, use the canonical source and target IDs and the exact `supportIds` to build the route. Carry the selected snapshot, context, detail and policy into the request. [Workspace provider](../../../apps/narys/src/feature/architecture/ui/projection-canvas/workspace-provider.ts:63) · [Server route validation](../../../apps/narys/src/feature/semantic-model/application/projection/projection-navigation.ts:264)
- `ProjectionCanvas` indexes one default action per node and supplies the selected node's complete action list to the inspector. Preserve that list and use the existing Back and Forward frames for scene, selection and viewport. [Canvas actions](../../../apps/narys/src/feature/architecture/ui/projection-canvas/ProjectionCanvas.tsx:206) · [Session navigation](../../../apps/narys/src/feature/architecture/ui/projection-canvas/session.ts:115)
- `WorkspaceInspection` derives its source citation from the primary record or a control-flow transition. For a qualified relationship edge, use `detail.progression` to select the transition or its `witnessId`. Pass that citation through Evidence and Source with the same scene selection. [Inspector adapter](../../../apps/narys/src/feature/architecture/ui/projection-canvas/WorkspaceInspection.tsx:29) · [Server progression detail](../../../apps/narys/src/feature/semantic-model/application/projection/sir-inspector.ts:507)
- `CanonicalWorkspace` presents the first completed comparison supplied by `WorkspaceProjectionProvider`. In the continuity replay the endpoint exposed the independent comparison while the earlier job remained queued. Showing the pending interval under SPEC-022 requires a protected source of merge status as well as the completed comparison list. [Workspace comparison selection](../../../apps/narys/src/feature/architecture/ui/projection-canvas/CanonicalWorkspace.tsx:111) · [Comparison provider](../../../apps/narys/src/feature/architecture/ui/projection-canvas/workspace-provider.ts:147) · [Continuity verification](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-003-contiguous-map-advancement.md)
