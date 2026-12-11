---
title: "ADR-0027: Resolve context per applicable semantic support"
status: "Accepted"
date: "2026-12-07"
authors: "Narys engineering"
tags: ["architecture", "projection", "context"]
supersedes: ""
superseded_by: ""
---

# ADR-0027 — Resolve context per applicable semantic support

## Status

**Accepted** on December 7, 2026 for the Projection Engine architecture and specification handoff. [Approval record](../approvals/projection-engine-architecture.md)

## Context

One canonical assertion can have different admitted supports. Context can qualify resolution, implementation or meaning. The current engine rejects some snapshots before considering which facts the requested scope needs. It also has a narrow exception for qualified workflow evidence. [Baseline F05](../research/2026-12-07-projection-engine-baseline.md#4-findings)

## Decision

Resolve applicability within the request closure and evaluate each premise against the same effective selection. Contextless views use globally applicable support. Selected views require explicit supported context IDs and positive compatibility evidence for combinations. Start with verified application-resolution selections and applicable global support. Publish additional combination rules only with reviewed evidence and a policy pin.

Preserve the exact context on a qualified workflow. Use explicit qualified selection and representation in the new policy. A relevant unsupported context withholds the affected assertion and produces a scoped disclosure. Unknown or incompatible explicit selections fail closed.

## Consequences

- **POS-001** Supported views can proceed when an unrelated part of the snapshot contains unsupported context.
- **NEG-001** The engine and inspector need the same precise support resolution. Some legitimate alternatives remain unresolved until their context contract is established.

## Alternatives considered

- **ALT-001** Continue rejecting whole snapshots that contain unsupported context. This prevents merging incompatible assertions while also excluding unrelated valid scopes.
- **ALT-002** Union all contextual assertions into an overview. This lets statements from incompatible configurations appear as one relationship. Admitted support would no longer identify what the displayed view establishes.

## Implementation notes

- **IMP-001** Verify unrelated context insertion, compatible and incompatible selections, alternative implementation bindings, and partial evidence. In every derived relation assert all required premises are applicable. Add a test that removes one premise and observes the failure.
- **IMP-002** Continue to resolve historical legacy requests under their original contract during migration. Roll back to that policy as a unit if required. New qualified scenes, witnesses, and cursors have their own effective version.

## References

- **REF-001** [Canonical assertion supports](../../packages/semantic-model/executable-contract.md#record-structure) · [Relationship admission rules](../../packages/projection/relationships/README.md#2-candidate-selection-and-admission)
