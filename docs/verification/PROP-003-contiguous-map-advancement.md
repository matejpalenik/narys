# PROP-003 Contiguous map advancement

[Verification manifest](PROP-003-contiguous-map-advancement.yaml)

## Property and harm

An independently supported later comparison can publish across an earlier analysis gap using its own before and after revisions. The displayed area map stays at the last supported revision until the missing interval is resolved and coverage is checked again. A later claim that depends on the missing analysis stays unconfirmed. Advancing the map too early would make the displayed revision promise coverage that the stored evidence cannot establish. [SPEC-022 and SPEC-023](../../SPEC.md#3-observable-behavior) · [CONF-014](../../SPEC.md#4-conformance-cases)

## Bounded model

The model uses three revisions and two adjacent intervals. A comparison for the later interval always cites that interval's endpoints. The test visits 19,607 non-empty sequences of up to five events. It includes earlier failure and recovery, independent and dependent later evidence, coverage recheck, repeated outcomes, stale leases, and interrupted writes. A stale lease or interrupted write leaves committed state unchanged.

Removing the model's continuity guard gives a witness with an earlier failure followed by a checked independent comparison. The comparison becomes visible, and the broken model advances directly from the starting revision to the later revision while the gap is still open. The intact model keeps the starting revision visible. After earlier recovery and coverage recheck, it advances with the same comparison.

## Correspondence and limits

The SQLite harness exercises `SqliteMergePublicationWriter.commitPublication` and `ArchitectureWorkspace.advanceIntegration`. An earlier source read fails. The later comparison is visible at its own before and after revisions while the main Canvas stays at the starting revision. After the retry establishes the earlier interval, the store rechecks the completed chain and advances the map. The original comparison still resolves at the same revisions.

In a disposable copy, removing the aggregate's before-revision check and allowing the store to select any complete noncurrent endpoint advanced the map to the later revision while the earlier gap still appeared. The SQLite harness detected that mismatch.

The model bounds the ordering check to two intervals. The application witness covers selected SQLite transitions under controlled ordering. Neither method checks provider quality, arbitrary histories, or all SQLite lock schedules.
