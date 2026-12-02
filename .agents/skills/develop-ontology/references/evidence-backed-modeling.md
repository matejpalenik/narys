# Evidence-backed modeling (optional)

Use for ontologies representing claims derived from artifacts, observations, analysis or testimony.

## Separate three layers

1. Domain: what exists or can occur, its identity, relationships and constraints.
2. Claim/evidence: what an analysis asserts about a specific source/snapshot/context, how it was established, and what remains unknown.
3. Consumer projection: what a user sees at a given abstraction level, including aggregation, uncertainty and navigation.

Choose the least complex representation that preserves the CQs. Direct OWL object properties are enough for context-independent relations. If facts depend on time, source revision, configuration, guard or transaction, use a qualified assertion or relation occurrence with explicit participants. Where useful, reuse PROV-O entities/activities/agents and derivation relationships with precise alignment. Do not conflate an extraction activity with the operation described in code. PROV-O does not supply all domain-specific evidence sufficiency rules.

| Evidence field | Purpose |
|---|---|
| Source identity | Repository or corpus identifier, immutable revision/snapshot and path |
| Span | Exact range in that artifact (coordinate convention specified) |
| Derivation | Extractor/rule version, observed assertion or inference and inputs |
| Semantic role | What this span establishes: operation, target binding, condition, etc. |
| Coverage | Complete for this claim, partial, unresolved or contradicted; state basis |
| Context | Scope, configuration, lifecycle and other limiting assumptions |
| Rationale | Separate source-supported reason/decision; not proof of runtime behavior |

Use identities scoped to the real referent. Distinguish logical identity across snapshots from occurrence at a revision. Do not join targets solely on names, file paths or text similarity. Make identity reconciliation an explicit evidence-dependent operation. An unresolved binding is not a wildcard target, nor a concrete placeholder that asserts a false fact. Store partial observations separately or qualify their status; do not publish resolved relations from them. Distinguish source establishes a possible operation from evidence that an operation actually executed or committed.

Test that positive and incomplete cases preserve the distinction, and that removing evidence suppresses the supported claim. Verify source ranges against the pinned source bytes when available. OWL and SHACL can validate graph semantics/structure; they cannot prove source extraction correctness, completeness or truthful rationale. Those require separately executed extraction and evidence-review tests.
