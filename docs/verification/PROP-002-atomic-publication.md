# PROP-002 Atomic workspace publication

[Verification manifest](PROP-002-atomic-publication.yaml)

## Canonical implementation

The current SQLite harness rejects expired and replaced revision leases and stale workspace generations. It aborts both the head update and the job-completion update in separate tests. The candidate stays invisible and the valid retry seals the snapshot and completes the job. The correspondence and results below describe the historical implementation at its recorded revisions. [Canonical publication tests](../../apps/narys/tests/integration/sir-sqlite-publication.test.ts)

## Property and harm

A starting map, its evidence, the workspace pointer and the completed job become visible together under the current workspace version and worker lease. Merge publication applies the same rule to the comparison, its evidence, the job outcome and any resulting map advancement. An interruption leaves the prior state and permits retry. A partial or misdirected write can expose an incomplete map or leave a completed job with missing evidence. [SPEC-012, SPEC-020 and SPEC-021](../../SPEC.md#3-observable-behavior) · [CONF-001 and CONF-008](../../SPEC.md#4-conformance-cases) · [ADR-0019](../adr/adr-0019-revision-bound-evidence.md)

## Method and correspondence

The Vitest harness executes the actual SQLite transaction and lease code. A temporary SQLite trigger aborts after the map and pointer are staged and before the job is completed. The harness closes and reopens the database, acquires a new lease and retries, then attempts replay.

| Check                                                                      | Relevant code                                                                          |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| The lease is current and belongs to the workspace                          | `SqliteAnalysisJobs.leaseDue` and `SqliteWorkspacePublicationWriter.commitPublication` |
| The accepted transition matches the current workspace version              | `SqliteWorkspacePublicationWriter.commitPublication`                                   |
| Evidence, map pointer and completion roll back and commit together         | The SQLite transaction in `commitPublication` and architecture migrations              |
| Retry and replay leave one readable publication                            | `SqliteAnalysisJobs`, the publication key and `SqliteWorkspaceReadAdapter.read`        |
| Comparison, evidence, completion and contiguous map update commit together | The immediate SQLite transaction in `SqliteMergePublicationWriter.commitPublication`   |
| Managed setup commits the workspace, initial grant and pinned run together | `WorkspaceCommands.configure` and `SqliteWorkspacePublicationWriter.saveConfiguration` |
| Pinned inventory entries, digest and run phase commit together | `RepositoryAnalysis.runDueWork` and `SqliteRepositoryAnalysisStore.saveInventory` |
| Managed generation, pinned evidence, coverage, workspace pointer and extraction completion commit together | `SqliteExtractionStore.publish` and `SqliteExtractionStore.active` |

The #11 setup trigger aborts the initial run insert after the workspace and grant writes. The inventory trigger aborts the second batch after SQLite stages 250 entries and updates the run phase and digest. The check inspects SQLite state and the Files response after the failure, then retries at the accepted commit. [SPEC-001 and SPEC-025](../../SPEC.md#3-observable-behavior) · [#11 local results and failing cases](managed-extraction-issue-11-property-verification.md)

## Results

Setup refused to queue work when the authorized session ended during source loading. The harness rejected an expired lease, a replaced lease, a stale workspace version and a transition from another workspace. An interrupted write rolled back both staged changes. A fresh lease recovered once after reopening, and replay left the single publication intact. In isolated variants, removing the lease expiry predicate or removing the transaction caused the corresponding check to fail.

The merge harness aborts at the map pointer write, after staging a comparison and its evidence. The previous map stays visible, the comparison is absent, and work remains retryable. Recovery adds the comparison once. In an isolated variant with the publication transaction removed, the comparison became visible despite the aborted pointer write. The harness detected the partial publication.

The #12 harness aborts the extraction completion update after staging the first generation, its evidence, and the workspace pointer. SQLite retains the previous pointer, version and extraction checkpoint. Files stay ready at the accepted revision and the first map stays pending. Retry commits one generation and its completion. Replay leaves the same generation intact. A stale extraction fence and a stale workspace version each prevent publication. [#12 baseline](../approvals/managed-extraction-issue-12-baseline.md) · [#12 verification and failing cases](managed-extraction-issue-12-candidate.md#workspace-property-verification)

After managed publication, the harness replays the original authorized setup command and verifies that it returns the same pin. The workspace loader reads the generation selected by the managed extraction record.

## Limits and maintenance

The configured onboarding harness interrupts the initial work-list write and restarts the extraction worker during source staging and turn reconciliation. The worker recovers all 66 logical scopes, retains two pending when 64 are running, and publishes one generation after the final outcome. The separate publication harness detects a variant that permits a map write while a scope is pending. [Configured onboarding evidence](managed-extraction-issue-12-configured-onboarding.md#failing-witnesses)

The cases cover controlled write order and recovery after a transaction abort. They give no general proof of crash behavior or arbitrary scheduling. See [PROP-003](PROP-003-contiguous-map-advancement.md) for order and coverage during catch-up.
