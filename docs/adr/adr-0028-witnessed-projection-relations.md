---
title: "ADR-0028: Derive and aggregate relationships with versioned witness rules"
status: "Accepted"
date: "2026-12-07"
authors: "Narys engineering"
tags: ["architecture", "projection", "evidence"]
supersedes: ""
superseded_by: ""
---

# ADR-0028 — Derive and aggregate relationships with versioned witness rules

## Status

**Accepted** on December 7, 2026 for the Projection Engine architecture and specification handoff. [Approval record](../approvals/projection-engine-architecture.md)

## Context

Existing policies identify specialist witnesses. Production architecture scenes emit only a subset. High-level views also need to represent several interactions between collapsed owners while preserving exactly what each interaction establishes. [Baseline F04 and F06](../research/2026-12-07-projection-engine-baseline.md#4-findings)

## Decision

Use the closed relationship policy and typed implementations grouped by semantic family. Check endpoint kinds, exact witness premises, applicable resolution and context, direction, modality, binding level and qualifiers before producing a contribution. Share the witness interpretation with inspection. Encode recipe identity and effective version. Separate the exact executable cut from architectural aggregation.

Use witnessed endpoint ownership to group directional contributions with identical applicable qualification. Distinct qualifiers stay separate unless an approved alternative-set representation retains them explicitly. Keep each interaction identity, original pair, qualifiers and evidence. Count a canonical interaction once and page its supporting contributions under the same authorization, exact result and policy. State when the total is known, lower-bounded, or unmeasured.

## Consequences

- **POS-001** A developer can add a supported family without changing general scope or flow behavior. An inspector can explain a summarized edge.
- **NEG-001** More evidence needs bounded traversal and storage for a scene selection. A family that lacks witnesses remains unresolved and may reduce visible connectivity.

## Alternatives considered

- **ALT-001** Emit edges from arbitrary references or similar names. This cannot establish endpoint meaning, behavior, or applicable context.
- **ALT-002** Embed all contributing semantic data in every edge. Large scopes would violate output limits. A typed, scoped inspector page preserves evidence on demand.

## Implementation notes

- **IMP-001** Keep existing direct recipes and exact flow cases. Enable one specialist family with positive and absent, contradictory or incompatible support cases. Require independent fixture expectations and inspection parity.
- **IMP-002** Version changed wire and policy semantics together. During the migration one version can omit newer capabilities. Rollback restores the prior version's complete contract. The new recipe must fail closed when disabled or unsupported.

## References

- **REF-001** [Closed relationship policy](../../packages/projection/relationships/edge-policy.json) · [Projection wire contract](../../packages/projection/contract/README.md)
