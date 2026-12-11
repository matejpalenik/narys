---
title: "ADR-0026: Use a bounded semantic reader for projection"
status: "Accepted"
date: "2026-12-07"
authors: "Narys engineering"
tags: ["architecture", "projection", "persistence"]
supersedes: ""
superseded_by: ""
---

# ADR-0026 — Use a bounded semantic reader for projection

## Status

**Accepted** on December 7, 2026 for the Projection Engine architecture and specification handoff. [Approval record](../approvals/projection-engine-architecture.md)

## Context

A narrow scene currently restores and indexes complete SIR collections. PostgreSQL already stores the canonical rows and has directional and membership indexes. Exact membership and executable topology create a second constraint. A result can claim completeness only when the reader established it. [Baseline F02–F03](../research/2026-12-07-projection-engine-baseline.md#4-findings)

## Decision

Give the existing engine a request-bound semantic reader with typed, ordered, budgeted operations. The in-memory and PostgreSQL readers return the same canonical meaning. The application resolves and authorizes one exact sealed handle before reading. The engine owns context and projection decisions. Use existing canonical rows first.

Keep complete checks on seal, import and explicit audit. Bounded reads require a trusted durable verification stamp bound to the workspace, internal key, exact snapshot digest, schema and authoritative payload version. Check it in the same consistent database view as the scoped reads. Validate returned canonical facts and witness closure, and fail closed on missing verification or drift. Verify mutation guards and this trust boundary before cutover.

## Consequences

- **POS-001** A fixed scope can be retrieved without reconstructing unrelated facts. A contributor can verify its semantic result offline.
- **NEG-001** Batching adds round trips. Scoped verification requires an explicit seal and completeness boundary. A broad scope may need a typed fallback or a verified, reproducible summary.

## Alternatives considered

- **ALT-001** Retain full snapshots with a larger cache. This preserves current behavior while leaving cold restore and per-request indexing dependent on total graph size.
- **ALT-002** Precompute all scenes or expose unrestricted recursive queries. Route, context, pagination and expansion vary by request. These approaches move or obscure the work limits and risk a second policy engine.

## Implementation notes

- **IMP-001** Start with one structural endpoint, a member page and an inspector witness. Retain the old path until comparison and integrity tests pass. A per-lens rollback restores the old behavior while compatibility is supported.
- **IMP-002** Use actual PostgreSQL tests for immutable payload, a stale proof after out-of-scope payload change, keyset and cancellation. Compare query plans and scoped work with unrelated graph growth. If an index needs materialization, key it by exact seal and policy and prove stale or partial rebuilds cannot appear ready.

## References

- **REF-001** [PostgreSQL persistence decision](adr-0025-postgresql-persistence.md) · [Canonical persistence and bounded reads](../../packages/semantic-model/persistence/README.md)
