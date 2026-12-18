---
title: "ADR-0029: Pin revision comparison to immutable semantic snapshot pairs"
status: "Accepted"
date: "2026-12-07"
authors: "Narys engineering"
tags: ["architecture", "comparison", "publication"]
supersedes: ""
superseded_by: ""
---

# ADR-0029 — Pin revision comparison to immutable semantic snapshot pairs

## Status

**Accepted** on December 7, 2026 for the Projection Engine architecture and specification handoff. [Approval record](../approvals/projection-engine-architecture.md)

## Context

Canonical identity is revision-scoped. The existing callable matcher uses an exact declaration tuple and source-span digest. The current comparison result slot is tied to an integration. The semantic store can retain more than one immutable snapshot for a source revision, while worker jobs currently key by workspace and revision. [Baseline F08–F09](../research/2026-12-07-projection-engine-baseline.md#4-findings)

## Decision

Keep record identity and placement identity as specified. Compare exact authorized base and head snapshots, with an explicit matcher and compatibility policy. Store evidence-bearing correspondence separately. Confirm a match only when registered evidence uniquely establishes it. Preserve ambiguity and insufficient evidence. Confirm addition or removal only with compatible coverage of the relevant opposite scope.

Treat an authorized correction at the same commit as a distinct analysis generation. A different admitted body has its own seal. Fence readiness, completion and activation by the exact attempt generation, source and selected seal. Use the expected endpoint seals for continuity and preserve the last supported head when a correction cannot advance. Keep retention references for the head, retained comparisons and retained published evidence independent of scene handle expiry.

## Consequences

- **POS-001** A comparison remains reproducible when the current map moves. A corrected generation is distinguishable from a repository change.
- **NEG-001** Some renames, splits and merges remain unresolved. Immutable pairs need bounded retention and explicit referenced-snapshot handling.

## Alternatives considered

- **ALT-001** Allocate global record IDs across commits. This embeds a correspondence judgment in the identity of immutable assertions and obscures ambiguity.
- **ALT-002** Use Git commits or a mutable integration slot as the comparison identity. The same commit can acquire new admitted knowledge, and a later computation could change the evidence for an open comparison.

## Implementation notes

- **IMP-001** Keep current callable results during migration and label each pair as branch landing or PR contribution according to its provenance. Test verified moves, ambiguous matches, incompatible versions, incomplete opposite coverage, and pair access during role or origin revocation.
- **IMP-002** Verify same-commit stale replay and overlapping corrections and branch advancement with the PostgreSQL publication harness. Roll back the new path while preserving sealed history and evidence. A future purge requires a privileged, approved release and removal of retention references.

## Shadow comparison amendment · 2026-12-17

The worker can compute a versioned assembly root alongside the draft.4 identity. Within v1, compare roots only for equal logical snapshots, including source revisions, producer runs and every support. Equal local content across different roots establishes neither record continuity nor equivalent evidence. Compare different encodings by their complete draft.4 expansion. Reject unknown versions. The existing snapshot pair, authorization checks and publication protocol remain authoritative. Public references, native storage and activation require a later decision.

## Native admission amendment · 2026-12-17

The worker can admit an exact `assembly:v1` root and its draft.4 export together. Pin the root before validating the candidate. Require the authorized derivation to reproduce both identities. Reject an unknown version, mismatched export or changed derivation. An in-process grant applies to this pair only. Earlier draft.4 consumers retain their own admission and read paths. No public reference, storage format, comparison matcher or activation policy changes.

## References

- **REF-001** [Canonical identity and persistence](../../packages/semantic-model/persistence/README.md#revision-comparison-and-retention-boundaries) · [Automated publication](adr-0018-automated-map-publication.md) · [Evidence retention](adr-0019-revision-bound-evidence.md)
