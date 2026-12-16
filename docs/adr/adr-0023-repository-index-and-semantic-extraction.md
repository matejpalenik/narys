---
title: "ADR-0023: Repository indexing and semantic extraction"
status: "Accepted"
date: "2026-12-02"
authors: "Narys product owner and architecture design"
tags: ["architecture", "decision", "extraction", "ontology"]
supersedes: "ADR-0007"
superseded_by: ""
---

# ADR-0023: Repository indexing and semantic extraction

## Status

**Accepted** by the product owner on December 2, 2026. This replaces selected-area onboarding in [ADR-0007](adr-0007-starting-map-scope.md).

## Context

The canvas needs repository-wide orientation and source-backed drill-down. The [full repository Storybook](https://github.com/matejpalenik/narys/blob/0c0394960b039089643e4dc776e85ad394acab16/apps/storybook/src/NarysRepositoryExtraction.stories.tsx) demonstrates the intended view with authored data. The existing bounded source reader can miss decisive files and does not establish repository coverage. [Repository analysis research](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/research/2026-12-02-managed-agents-repository-extraction.md)

## Decision

1. **Index the repository in Narys.** Inventory the complete tracked Git tree with paths, modes and blob IDs. Detect project roots from workspace and compiler configuration. Classify deployable applications, worker processes, shared packages and tooling using wired entry points and configuration. One package can expose multiple runtime surfaces. Index supported TypeScript projects with pinned SCIP tooling in isolated workers. Store postings for symbols, imports and references across project boundaries with tool, configuration and source identities. Classify every tracked path and record unsupported languages, exclusions and incomplete indexes. Defer Python indexing. [SCIP indexer](https://github.com/sourcegraph/scip-typescript#quick-start) · [SCIP protocol](https://github.com/scip-code/scip/blob/main/scip.proto)
2. **Extract and assemble semantic claims.** Plan investigations across the supported repository during onboarding. Seed them from discovered entry points and declarations such as routes, worker invocations, migrations and tables. Use an approved registry to propose eligible module bundles per scope. The skill confirms applicability from source and may propose additional eligible modules or evidence. Narys verifies the exact module versions, dependency closure and task scope before admission. Run bounded investigations across files and packages using the index. Reconcile stable identities, check source correspondence against rule-specific evidence, and assemble one revision graph. [Ontology catalog](../../packages/ontology/README.md) · [Source checks](adr-0020-first-slice-source-checks.md)

Use the same workflow for any authorized repository. Select modules from evidenced capabilities and compatible approved versions. Apply an approved bridge where both capabilities and the cross-boundary binding have support. Keep dynamic bindings and gaps in ontology coverage explicit. Model navigation with supported containment or documented projection groups. Collapsed relationship edges summarize supported lower-level claims. The Files view uses the full inventory. The Components view uses the verified graph.

## Consequences

- **POS-001** Onboarding measures inventory, index and semantic coverage separately. Workflow investigations can cross browser, server, worker and storage boundaries and retain source provenance.
- **NEG-001** Configuration, generated inputs or dynamic binding can widen an investigation or make it inconclusive. The graph needs explicit gaps, together with a record of what was checked.

## Alternatives considered

- **ALT-001** Analyze independent folder or token batches. Use project partitions for indexing and scheduling. Use symbol-linked workflow slices for semantics because routes, logic and persistence can cross those partitions.

## Implementation notes

- **IMP-001** Keep signed GitHub App merge and tracked-branch signals plus history reconciliation. Diff pinned revisions. Reindex affected projects and invalidate their dependent claims and formerly unresolved lookups. Widen analysis when configuration or dependency changes make the affected scope uncertain. Consider CI only as a later source of trusted artifacts bound to a verified commit. [Merge detection](adr-0005-merge-detection.md) · [Integration revisions](adr-0009-merged-revision-attribution.md)
- **IMP-002** Bind accepted selection and fragment artifacts to the immutable task, source, index and module versions. Require typed evidence roles, a support decision, coverage and invalidation dependencies. Set the partial publication policy in specification. Verify a pinned cross-boundary workflow and a comparison repository with a different supported stack. Verify incremental and clean-rebuild agreement at the same revision. Measure large-repository performance when setting a scale target.

## References

- **REF-001** [Managed extraction runtime](adr-0022-managed-codex-extraction.md)
- **REF-002** [Semantic graph transport and display projection](../../.agents/skills/extract-semantic-model/references/graph-contract.md)
