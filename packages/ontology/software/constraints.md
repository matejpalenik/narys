# Software constraints

**Approved modelling rules; integrated implementation; full release validation pending.** The formal SHACL file retains neutral backend constraints and adds foundational constraints. The SPARQL integrity query adds join/graph checks. Shape validation is a closed-world check of submitted claims, not OWL inference of missing facts.

## Identity and evidence

- Preserve all reused term IRIs. The source definitions of generic terms are copied unchanged; added superclasses are approved in the core; extension mappings are documented separately.
- Source occurrence identity follows repository revision, source module, symbol/lexical scope and a stable occurrence discriminator (precise position when available). Distinguish multiple invocations on the same line. A structural identity and a projected identity are not the same. Cross-revision reconciliation is separate; never claim that a line number or label alone is stable across commits.
- Each source-derived element or claim requires one or more relevant source spans; synthetic control points use evidence from their governing construct. Evidence spans retain the existing positive, one-based inclusive line convention and optional one-based inclusive columns. Validate actual source bytes, column bounds and revision/context separately from SHACL.
- When both are recorded, a call site’s declared caller must equal its flow owner. Unknown target: keep the written reference and local call site; omit an unsupported binding. A binding's existing `declared` vs `implementation` level matters. No name-based effect inference.
- Each role claim has a subject, a role, a claim basis and evidence. `inferred` means an interpretation, not a fact of runtime execution; `source-supported` means the claim is supported by the cited source. An effect claim has a kind, subject, evidence and basis; add a target only if established. Domain modules retain stricter effect rules. Do not produce a verified canvas effect edge from an inferred label.
- The generic effect kind is a named string owned by the relevant domain vocabulary, not unrestricted free text in production. Controlled effect registries and their validation belong to the relevant extension review.

## Structure, containment and flow

| Area | Rule | Initial enforcement |
|---|---|---|
| Structural decomposition | No composition cycle; dependencies may be cyclic. Multiple logical perspectives must not be interpreted as physical ownership. | Integrity query; endpoint shapes. |
| Callable body | Optional root region (a declaration can lack source body); at most one modeled root. Root agrees with owner and is not contained by another behavior element. | SHACL + integrity query. |
| Behavior containment | Direct parent is a behavior occurrence, normally a region; an action can contain evaluated subexpressions. Child has one parent, same callable owner and unique positive sibling source order. No containment cycles. | SHACL + integrity query. |
| Synthetic control point | Point belongs to exactly one governing region with the same owner. It does not claim a source statement. | SHACL + integrity query (including unique-membership checks). |
| Transition | One source, target, owner and kind. Endpoints are actions or explicit control points, not whole collapsed regions. Endpoints belong to the same callable. | SHACL + integrity query. |
| Conditional transitions | True/false edges name the applicable guard; case edges record written expression. Collection traversal distinguishes next/exhausted without requiring an invented source predicate. | Integrity query. |
| Branch | Case branches name their written case expression. Preserve alternatives and fallthrough when present. A missing `else` or `default` does not imply a missing control-flow alternative. | SHACL + integrity query; completeness checked against source. |
| Loop | Distinguish pre-test, post-test, counted, collection and unconditional loops. A collection iteration names its input expression and must have kind `collection`. A modeled pre-test or post-test loop must identify its written guard. Cyclic flow is allowed. | SHACL; language-specific semantics separately checked. |
| Exception boundary | Identifies protected region, zero or more catches and optional finally. These regions are direct contained children. | SHACL + integrity query. |
| Cleanup | Enter/resume edges carry boundary, pending completion kind and token. A resume must match an entry in the same callable/boundary; the token is preserved through shared cleanup, and a new abrupt completion may override it. | SHACL + integrity query; semantic feasibility and nested cleanup require source-aware validation. |
| Behavior group | References existing descendants of one source region; does not create executable containment, flow or a callable. | SHACL + integrity query. |
| Selected trace | Existing Behavior path continuation is acyclic; one syntax occurrence can appear on multiple distinct trace segments. This is not the graph's cyclic control flow. | Retained shapes + integrity query. |

## Static module references and selected resolutions

- A source module has one or more pinned spans that share one repository, revision and file. No two source-module identities may have the same repository/revision/file key in a submitted graph.
- A written static import or re-export binding identifies its issuing module, nonblank specifier, written local name and referenced export name. Its kind is `import` or `re-export`. Usage is optional; when established it is `value` or `type-only`. Absence means unknown, not value usage. The reference cites the issuing file.
- A module resolution assesses exactly one written reference and records `resolved` or `unresolved`, with evidence in the issuing module revision. A resolved finding has a located module. Any located module must share the issuing module's repository and revision. A finding has at most one continuation; a continuation requires a resolved hop to the next binding's issuing module. A later hop may be unresolved. Selected resolution chains are acyclic; module dependency graphs may be cyclic. A re-export exposes the name requested by the preceding binding.
- A Next.js checked application is not required by the foundation. The specialist validates checked application identity and runtime value paths in its own context. General compiler configuration/provenance belongs to the SIR contract.
- These constraints describe static named import/re-export bindings, not all module systems, dynamic imports, anonymous side-effect imports or arbitrary compiler resolution rules. Source-aware validation must verify the actual binding and configuration.

## Partial versus complete analysis

A structural finding can be valid before a behavior graph is available. The new flow-owner constraints do not require all pre-existing call sites to have a graph. Gaps identify the unanalysed subject and specific reason. Omission is not negation; partial models are not proof that no other path exists. Validate all positive claims regardless of coverage. Full validation of lexical ownership, expression evaluation order, control-transfer targets, reachability, completeness, revision consistency across relations, branch exclusivity, and language-specific exception rules remains a source-aware task. A submitted positive assertion of a pre/post-test loop, collection iteration or synthetic point must satisfy its local invariants even in a partial model. If the necessary source construct has not been analyzed, omit the incomplete construct and record an analysis gap on the enclosing subject.

## Verification

Use the existing `develop-ontology` validator with the proposed manifest after review. Run the relationship integrity query against the union of the ontology and fixture. Existing backend-specific invariants remain in backend/bridge validators until migrated and verified. Do not claim OWL 2 DL/HermiT coherence or complete SHACL conformance from successful Turtle parsing alone.
