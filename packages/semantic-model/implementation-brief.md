# Codex implementation brief — canonical SIR domain boundary

## Objective

Implement the canonical SIR domain model and its admission boundary in Narys, using the executable reference contract as the behavioral specification. The first vertical slice must serialize, admit and round-trip the authored bank-account fixture independently of any LLM or the canvas.

## Read before implementation

- Repository `AGENTS.md`, engineering standards, architectural conventions and existing SIR-related source.
- `packages/semantic-model/sir-record-catalogue.md`, `ontology-mapping.json`, `extension-contract.md`, `extension-registry.json`.
- `packages/semantic-model/executable-contract.md` and the executable `executable/` package.
- `packages/ontology/README.md`, `federation.json`, the applicable authored shapes and integrity queries, and the module-constraint validation instructions.

## Scope and requirements

1. Verify pins against actual repository inputs. Evaluate where to place the SIR boundary using existing architecture conventions. Keep source of truth in the reviewed mappings and registry; generate serialization types and JSON Schema in CI and fail on drift.
2. Implement the immutable snapshot aggregate, typed IDs and value objects, closed primary record/facet/association unions, normalized references, coverage and provenance. Retain full specialist inventory. Allocate IDs using trusted identity policies independent of compatible classifications; test identity reuse and preservation of separate supporting contexts without duplicate ordinary associations. Use the `supports` entries to preserve per-run evidence, basis and context.
3. Implement admission using a standard Draft 2020-12 schema validator, executable domain/graph invariants, the existing pinned ontology SHACL and SPARQL runner, and trusted source-aware evidence/identity checks. Keep one primary repository revision per snapshot and authorize any additional immutable evidence origins against the trusted acquisition manifest before reading bytes. Include each evidence origin in span identity keys; never fall back to same-path files from the primary checkout. Do not flatten conditional constraints or certify source accuracy from hashes alone. Fail closed when any mandatory gate cannot execute.
4. Implement the bounded extraction task and proposal contracts, strict schema generation and validation, and an application-service reconciler for authorized handles and trusted anchors. Deterministic facts are authoritative; no agent may assign canonical IDs or overwrite source facts. Do not build an agent harness in this slice.
5. Implement the bidirectional RDF codec with the exact predicate/class mapping and separate provenance metadata. Preserve qualified evidence, identity/classification, unresolved states and contextual support of ordinary associations and genuinely qualified findings. Use a standards-compliant parser/serializer; use the reference's fixture parser only as a regression oracle, not production code.
6. Validate the authored bank-account golden fixture in explicit fixture mode after all required gates; fixture aliases and provenance must never be published through production admission. For a publication test, construct trusted revision-scoped identities and verified production support through the actual allocator/reconciler; compare registered assertion closure and source evidence. Run the supplied `test:federation` transport regression over the 38 reference graphs. Treat legacy RDF annotations, scenario-only graphs and source-missing graphs as distinct from admitted canonical snapshots. Exercise representative positive/negative fixtures for each specialist module and the foundation's module-reference cases. Record expected stricter-SIR gaps explicitly; do not fabricate them or relax admission to pass a fixture.

## Acceptance criteria

- Every registered class and predicate is accounted for. The generated model has 140 primary kinds, 16 permitted facet kinds and 83 association kinds at these pinned versions. Unknown fields, terms, unsupported classifications and inconsistent pins are rejected.
- Production TypeScript typechecking, lint, formatting and project tests pass; generated schema/type synchronization is verified in CI. The reference regression suite passes, and production validators exercise all mandatory authored constraints. The real Ajv integration must pass with the pinned Node and dependency versions.
- The bank-account golden fixture preserves all 1,974 ontology facts under the approved equivalence rule; the admitted SIR contains canonical records and associations, with all source spans verified against pinned bytes. An unchanged round trip has the same normalized SIR content; a changed admitted fact creates a new snapshot.
- Fastify and the other specialist modules preserve their distinct contextual findings and valid facets, and existing negative fixtures fail the correct gates. If a valid ontology fixture violates the stricter SIR coverage contract, document and test that outcome rather than altering the semantic mapping.
- Tests establish that source paths, spans, references, classes, coverage, ownership, guards, cleanup, module resolution and provenance cannot be corrupted through parsed JSON. No production admission is possible if the ontology or source adapter is unavailable.
- A scoped extraction response is schema-checked and reconciled; unknown handle, incompatible facet, prohibited predicate, unauthorized identity slot, and ungrounded evidence are rejected. A partial result is valid only when positive assertions conform and missing analysis is explicit.
- No free-text edge type, generic metadata bag, duplicate graph, duplicate identity by specialization, or uncontrolled effect-kind vocabulary is introduced.

## Non-goals

Do not redesign persistence, extraction orchestration, agents, canvas, PR diffs, presentation contracts, cross-revision reconciliation or deployment in this slice. No speculative framework abstraction or compatibility layer for the replaced graph. Do not generate one ticket per ontology term. Keep this as one vertical boundary with independently verifiable implementation work.

## Completion

Report modified paths, commands/tests executed, ontology and source verification results, known withheld claims, and any unresolved adoption decision. If the repository lacks the required pinned validation toolchain or an identity rule cannot be supported, report the precise blocker. Do not describe the SIR as production-ready on reference-only verification.
