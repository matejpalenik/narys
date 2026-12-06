# Historical reference model validation — 0.1.0-draft.2

> This report records the earlier fixture-only run. The foundation has since been integrated; see [federation validation](../federation-validation.md) for the current state and regression results. Historical limitations below describe that earlier run.

**Result: scoped local reference checks passed. Full ontology release validation remains outstanding.**

| Check | Result |
|---|---|
| Turtle parsing | All 10 Turtle files parsed using RDFLib. |
| Vocabulary preservation | 52 classes, 80 properties. Formal ontology triples unchanged from draft.1 except version metadata; reused identifiers preserved. |
| Independent source inventory | TypeScript 5.8.3 AST: 47/47 selected occurrences matched by type and start line; all 15 call/new target references matched. Zero parse diagnostics; no semantic typecheck claimed. |
| Source evidence | All 88 line spans within the 101-line source, correct source path and revision pin; SHA-256 matches. |
| Competency queries | Six of six existing CQ ASK assertions returned true. |
| Golden behavioural assertions | Five of five new ASK queries returned true; checks for short-circuit conditions, switch, return status, dry-run and cleanup. |
| Positive graph integrity | Zero violations from amended relationship-integrity query. |
| Original negative overlay | All four expected integrity violation rows detected. |
| New independent negative fixtures | Five of five detected the expected new rule (missing region, multiple regions, caller/owner mismatch, collection-loop kind mismatch and missing loop guard). |

## Reference model scope

89 control-flow transitions, 16 synthetic control points, 12 semantic role claims, one behaviour group and five explicit analysis gaps. No target binding or concrete effect claim is asserted from unavailable implementations. The graph is a statement-level model with selected expression details; it is not a complete ECMAScript CFG or proof of path feasibility. The source inventory verifies chosen source occurrences, not every edge or all program semantics. See `instances.md`.

## Reproduction

`reference-validation.json` lists the positive graph, integrity query, six competency queries, five golden queries and five isolated negative graphs. Run the integrity query and ASK queries against the union of `ontology.ttl` and the referenced data graph, using RDFLib or the repository's SPARQL implementation. The positive graph must have zero integrity rows and all ASK queries must return true. Run the integrity query independently against each negative fixture and check its expected rule. `reference-validation-results.json` records actual results from RDFLib. `fixtures/source-construct-inventory.json` records the separately enumerated TypeScript AST occurrences. Compare the multiset of (canonical type, one-based start line, written target text for calls/new) against the reference graph, excluding implicit constructs as specified in `instances.md`.

## Outstanding release gates

- Full standards-compliant SHACL validation, OWL 2 DL profile validation and HermiT coherence were not executed here: the original repository validation toolchain was not available. The new SHACL shapes were parsed, and corresponding amended invariants were exercised through SPARQL integrity queries. The repository manifest remains unchanged in format; the local reference-test manifest is supplemental.
- Contrasting source fixtures (including another language and examples of domain integration) and the existing module/bridge regression suite have not been executed against the new foundation.
- No source-aware proof of all flow edges, complete language semantics, extraction quality evaluation, or production readiness is asserted.
- No original ontology module has been modified. Ownership transfer and federation migration are pending.
