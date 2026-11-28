# PROP-002 Atomic starting-map publication

[Verification manifest](PROP-002-atomic-publication.yaml)

## Property and harm

A starting map, its evidence, the workspace pointer and the completed job become visible together under the current workspace version and worker lease. An interruption leaves the prior state and permits retry. A partial or misdirected write can expose an incomplete map or leave a completed job with missing evidence. [SPEC-020 and SPEC-021](../../SPEC.md#3-observable-behavior) · [CONF-001](../../SPEC.md#4-conformance-cases) · [ADR-0019](../adr/adr-0019-revision-bound-evidence.md)

## Method and correspondence

The Vitest harness executes the actual SQLite transaction and lease code. A temporary SQLite trigger aborts after the map and pointer are staged and before the job is completed. The harness closes and reopens the database, acquires a new lease and retries, then attempts replay.

| Check                                                              | Relevant code                                                                          |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| The lease is current and belongs to the workspace                  | `SqliteAnalysisJobs.leaseDue` and `SqliteWorkspacePublicationWriter.commitPublication` |
| The accepted transition matches the current workspace version      | `SqliteWorkspacePublicationWriter.commitPublication`                                   |
| Evidence, map pointer and completion roll back and commit together | The SQLite transaction in `commitPublication` and architecture migrations              |
| Retry and replay leave one readable publication                    | `SqliteAnalysisJobs`, the publication key and `SqliteWorkspaceReadAdapter.read`        |

## Results

Setup refused to queue work when the authorized session ended during source loading. The harness rejected an expired lease, a replaced lease, a stale workspace version and a transition from another workspace. An interrupted write rolled back both staged changes. A fresh lease recovered once after reopening, and replay left the single publication intact. In isolated variants, removing the lease expiry predicate or removing the transaction caused the corresponding check to fail.

## Limits and maintenance

The cases cover controlled write order and recovery after a transaction abort. They give no general proof of crash behavior or arbitrary scheduling. Merge delivery, comparison publication and catch-up remain outside this starting-map property. Extend the check when another writer or integration state enters this transaction.
