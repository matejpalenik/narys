---
title: "ADR-0030: Compose future control views in the application"
status: "Accepted"
date: "2026-12-07"
authors: "Narys engineering"
tags: ["architecture", "workspace", "software-control"]
supersedes: ""
superseded_by: ""
---

# ADR-0030 — Compose future control views in the application

## Status

**Accepted** on December 7, 2026 for the Projection Engine architecture and specification handoff. [Approval record](../approvals/projection-engine-architecture.md)

## Context

Observed architecture, architectural intent, reported activity and verification findings have different authorities and update rates. One component can have several simultaneous work references. A proposal can include a prospective target or cite an older snapshot. A stable base projection remains useful on its own. [Release scope](../requirements/projection-engine.md)

## Decision

Use the application composition boundary for future change, proposal, activity and assurance views. Each input retains its own typed identity, version, provenance, authority, and exact snapshot reference. Resolve older targets through established correspondence when available. Expose unresolved targets explicitly. Future control services own ingestion, approval, conflict detection, delegation and intent verification. Authorized agent-facing queries can use the underlying scoped reader contracts directly.

## Consequences

- **POS-001** Frequent activity updates can reuse the immutable observed scene. Proposed entities remain visibly and semantically distinct from admitted facts.
- **NEG-001** Composition needs explicit targeting, ordering and access checks. Some stale or prospective targets cannot be placed on an observed scene.

## Alternatives considered

- **ALT-001** Add proposals and activity records to observed SIR. Their authorship and lifecycles would invalidate assumptions about canonical admission, trust and immutability.
- **ALT-002** Attach arbitrary data to renderer nodes. Targets would become dependent on visual placements and lose meaningful access, evidence and revision checks.

## Implementation notes

- **IMP-001** Specify typed identifiers and read boundaries for the approved scope. Prove with deterministic example inputs that separate intended and reported items can resolve established, stale, and unresolved targets without mutating observed inputs.
- **IMP-002** Grow a small use-case composer when an approved feature needs it. Defer ingestion, policy and orchestration. A composer can be disabled or evolved independently while preserving the base scene and its explanation. Future permissions, stale target presentation and retention require their applicable review.

## References

- **REF-001** [Approved canvas foundation](adr-0015-v1-canvas-foundation.md) · [Canonical source-first boundary](../extraction/README.md)
