---
title: "ADR-0031: Scope hosted sessions to project assignments"
status: "Proposed"
date: "2026-12-08"
authors: "Architecture design"
tags: ["architecture", "decision", "extraction", "coverage"]
supersedes: ""
superseded_by: ""
---

# ADR-0031 — Scope hosted sessions to project assignments

## Status

**Proposed** for the source-first extraction baseline. This decision needs approval before the affected program design can proceed.

## Context

SPEC-034 limits hosted source to the eligible project assigned to each investigation. Local compiler staging can include necessary first-party context outside that project. SPEC-037–039 require bounded continuation, recovery, and a single initial graph that accounts for all planned work. The approved source-first design calls for one repository-wide managed session. [Configured onboarding](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#7-configured-onboarding-scope-amendment) · [Coverage and composition](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#8-repository-architecture-map-amendment) · [Source-first design](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/SPEC.md)

At the pinned Narys revision, the local submission replay restored 403 eligible files spanning six configured projects in one simulated managed environment. The compiler and binder checked cross-project source locally. The live acceptance case needs the same pinned tree, project isolation, and an admitted graph with four verified workflows. [Pinned replay](../implementation/projection-engine/LIVE-ACCEPTANCE.md#offline-preparation-and-compiler) · [CONF-026](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#conf-026--live-map-of-the-eligible-narys-app)

## Decision

Give each eligible project assignment a managed session with an immutable source manifest for the accepted revision. Each environment receives only source authorized for that assignment. Resume bounded investigations in that environment while it remains available. When recovery requires restaging, reauthorize the assignment and reconstruct its verified inputs from the same commit.

Use one revision-level analysis to own the complete inventory, local structural analysis, and canonical graph. The worker can advance assignments sequentially under the existing lease and publication generation. It uses pinned local evidence to verify relationships that cross project boundaries. The admission checks require the exact premises for each relationship and record the reason when an expected premise is missing. Each assignment stays open while it has planned investigations awaiting an outcome. Publish one initial graph after the existing eligibility checks pass and every planned assignment has an outcome under SPEC-027.

## Consequences

- **POS-001** Hosted file manifests show which source each assignment received. The existing pinned inventory can still drive Files and local cross-project verification.
- **NEG-001** Multi-project runs require separate session receipts, continuation state, and disclosure checks. Reconciliation must show how distinct project contributions support the four required workflows. Session overhead and spend need measurement within the authorized run limit.

## Alternatives considered

- **ALT-001** Keep the repository-wide hosted session. The replay shows its current source manifest combines six eligible projects in one environment. That source disclosure conflicts with the assigned-project boundary in SPEC-034.

## Implementation notes

- **IMP-001** Design durable assignment identities, bounded continuation, and recovery of existing receipts before enabling live runs. Preserve each prior sealed snapshot and its evidence. Verify current authorization before each disclosure.
- **IMP-002** Verify two eligible projects with required shared compiler context. Observe every submitted manifest, interrupt and recover one assignment, and replay an accepted result. Check that replay has at most one graph effect. Check that the first publication waits for all required outcomes and preserves the verified cross-project handoffs.

## References

- **REF-001** [Managed extraction runtime](adr-0022-managed-codex-extraction.md)
- **REF-002** [Repository indexing and semantic extraction](adr-0023-repository-index-and-semantic-extraction.md)
- **REF-003** [CONF-021, CONF-025, and CONF-026](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#7-configured-onboarding-scope-amendment)
