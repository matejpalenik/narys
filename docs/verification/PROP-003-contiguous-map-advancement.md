# PROP-003 Contiguous map advancement

[Verification manifest](PROP-003-contiguous-map-advancement.yaml)

## Canonical implementation

The bounded model remains executable. The integration harness described below belongs to the historical implementation. The canonical worker validates the requested generation and exact comparison endpoints. Application correspondence to the earlier-gap rule remains unverified. [Contiguous advancement model](../../apps/narys/tests/integration/merge-continuity-model.test.ts) · [Canonical worker replay](../../apps/narys/tests/integration/sir-worker-cutover.test.ts)

## Property and harm

An independently supported later comparison can publish across an earlier analysis gap using its own before and after revisions. The displayed area map stays at the last supported revision until the missing interval is resolved and coverage is checked again. A later claim that depends on the missing analysis stays unconfirmed. Advancing the map too early would make the displayed revision promise coverage that the stored evidence cannot establish. [SPEC-022 and SPEC-023](../../SPEC.md#3-observable-behavior) · [CONF-014](../../SPEC.md#4-conformance-cases)

## Bounded model

The model uses three revisions and two adjacent intervals. A comparison for the later interval always cites that interval's endpoints. The test visits 19,607 non-empty sequences of up to five events. It includes earlier failure and recovery, independent and dependent later evidence, coverage recheck, repeated outcomes, stale leases, and interrupted writes. A stale lease or interrupted write leaves committed state unchanged.

Removing the model's continuity guard gives a witness with an earlier failure followed by a checked independent comparison. The comparison becomes visible, and the broken model advances directly from the starting revision to the later revision while the gap is still open. The intact model keeps the starting revision visible. After earlier recovery and coverage recheck, it advances with the same comparison.

## Correspondence and limits

The SQLite harness exercises `SqliteMergePublicationWriter.commitPublication` and `ArchitectureWorkspace.advanceIntegration`. An earlier source read fails. The later comparison is visible at its own before and after revisions while the main Canvas stays at the starting revision. After the retry establishes the earlier interval, the worker rechecks the later area against the newly available before map. The checked rename keeps its canvas identity when the map advances. The original comparison and its evidence remain readable at their pinned revisions. The recheck uses the existing record assertions and makes zero new model calls.

The harness also exercises a late partition that arrives while an overlapping branch job still holds a lease. The exact intervals replace the queued work and the stale lease cannot publish it. Previously published branch comparisons remain addressable when a complete partition replaces their Recent merges entry.

The Narys #5 regression uses its live before and after revisions and a delayed GitHub association fixture. A scheduled scan revisits the published branch comparison after both receipts have been acknowledged. Ambiguous associations leave it unconfirmed. A corroborated association upgrades the same comparison when its records are checked and retains its pinned evidence without adding another map publication. A separate replay retains earlier checked commit claims and source links for a declaration that inherited its identity from an earlier rename. The retry position is saved with the scan, so restarting the worker does not return every batch to the same intervals.

In disposable copies, removing the unresolved-interior guard let a coarse comparison advance the map past an open gap. Removing the exact-before recheck let a cached comparison advance the current map before identity was reconciled. The SQLite harness detected both violations.

The #12 initial publication adds a writer to the same workspace pointer. `SqliteExtractionStore.publish` can set that pointer only while it is empty, the accepted revision matches, and the lease and workspace version are current. The SQLite harness gives a valid initial extraction lease an existing map pointer before it attempts publication. The existing pointer and checkpoint stay intact. The approved slice keeps subsequent managed advancement and scoped retry in their own tickets. The three-revision, two-interval model therefore keeps its events and bounds. [#12 baseline](../approvals/managed-extraction-issue-12-baseline.md) · [#12 verification and failing cases](managed-extraction-issue-12-candidate.md#workspace-property-verification)

The model bounds the ordering check to two intervals. The application witness covers selected SQLite transitions under controlled ordering. Neither method checks provider quality, arbitrary histories, or all SQLite lock schedules.

Configured onboarding uses the same first-map pointer guard. The SQLite test still rejects a managed first-map write when the workspace already points at another revision. Removing the empty-pointer predicate in a disposable copy lets the managed writer replace that pointer and fails the check. [Configured onboarding evidence](managed-extraction-issue-12-configured-onboarding.md#failing-witnesses)
