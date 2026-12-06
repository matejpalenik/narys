# Validation rules for the standalone HTTP route-based backend module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 6 approved. [Domain ontology](ontology.ttl) · [Approved relationship contract](validation-reports/run-8GEPg7/approved-relationships.txt) · [SHACL shapes](shapes.ttl) · [Validation manifest](validation.json) · [Relationship integrity query](queries/relationship-integrity-violations.rq) · [Representative examples](instances.md).

Validate the submitted source graph with the approved class declarations and subclass links. A route declaration can keep `/files` with an unresolved mount. A call site can keep `repo.save` with no binding or with only a binding to the declared interface. Those records retain their evidence. They become resolved claims when the corresponding route or implementation evidence supports them.

## Validation layers

| Layer | Responsibility |
|---|---|
| OWL 2 DL | Retains the Step 5 domain axioms and open-world semantics. Type implications support reasoning. |
| SHACL Core | Checks asserted types, literal values, counts, evidence links, and local completeness. Use the submitted graph plus the asserted subclass hierarchy. Apply the shapes before OWL inference could supply an omitted endpoint type. [W3C SHACL](https://www.w3.org/TR/2017/REC-shacl-20170720/#ClassConstraintComponent) |
| SPARQL | Checks that independently valid records fit together in the same scope, ordered path, and repository revision. Run this after SHACL and require zero results for a valid graph. |
| Source verification | Establishes the code facts behind the graph, including framework registration semantics, mount composition, handler overrides, actual target resolution, guard reachability, and persistence responsibility. The graph checks establish whether the recorded pieces fit together. [Relationship contract](relationships.md) |

Use IRIs for relationship endpoints and assert their admissible classes. An asserted subclass satisfies its parent type. The shapes remain open to additional properties. Each backend source finding carries at least one pinned evidence link. Spans and revisions have their own required identity fields. A source location gives provenance for the observed part of a finding. Admitting a resolved claim still requires decisive evidence in the roles defined by the relationship contract.

## Literal datatypes and cardinality

Counts apply to each scoped subject. Ordinary text fields contain at least one non-whitespace character. The empty mount prefix is a deliberate value for an explicitly supported no-prefix registration. Absence of the prefix leaves it unknown. The HTTP method token and status range follow HTTP Semantics. [RFC 9110 §9.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.1) · [RFC 9110 §15](https://www.rfc-editor.org/rfc/rfc9110.html#section-15)

| Property | Datatype | Count and value |
|---|---|---|
| declares HTTP method | `xsd:string` | Zero or more case-sensitive HTTP tokens. Preserve the supported local declaration. |
| has HTTP method | `xsd:string` | Exactly one case-sensitive HTTP token per exposed operation. |
| has route fragment | `xsd:string` | Zero or one local path or pattern. Keep `/files` if its mount is unavailable. |
| has mount prefix | `xsd:string` | Zero or one effective prefix. An explicit no-prefix mount uses `""`. A populated prefix starts with `/`. An exposed operation requires a prefix value. |
| has mounted path template | `xsd:string` | Exactly one per exposed operation. Starts with `/`. Source verification checks the actual pattern and its construction. |
| has input name | `xsd:string` | Zero or one. A source-defined input such as the whole body can be unnamed. |
| has HTTP input location | `xsd:string` | Zero or one source-supported location, such as `body`. |
| has HTTP status code | `xsd:integer` | Zero or one, 100 through 599. The source can describe a response with an unknown or unspecified status. |
| has guard expression | `xsd:string` | Zero or one. A known predicate and the truth value needed by a selected path have separate representations. |
| has callable name | `xsd:string` | Zero or one. An inline callback can use its source occurrence as its identity. |
| has written reference text | `xsd:string` | Exactly one. Keep the written handler or call target designation even if resolution is missing. |
| has binding level | `xsd:string` | Exactly one of `declared` or `implementation` on a binding. With no supported target, keep the reference and omit the binding. |
| has unresolved detail | `xsd:string` | Zero or more. Record independent gaps on the appropriate mount, routing context, reference, or selected path segment. |
| has repository identifier | `xsd:string` | Exactly one per revision record. |
| has revision identifier | `xsd:string` | Exactly one per revision record. Source verification establishes immutability. |
| has source path | `xsd:string` | Exactly one path in the checked revision. |
| has start line | `xsd:integer` | Exactly one positive, one-based, inclusive line number. At most the end line. |
| has end line | `xsd:integer` | Exactly one positive, one-based, inclusive line number. |

## Occurrence and relationship rules

Identity follows the approved class boundaries. Keep distinct registration occurrences when the same declaration is mounted twice. A behavior segment belongs to a selected trace. Two segments can use the same call site and carry different bindings. Use one IRI for the same occurrence when its context and qualifications agree. The validation rules impose counts on submitted data and add no OWL equality, disjointness, or keys.

| Area | Shape and integrity rules | Questions |
|---|---|---|
| Route registration and mount | A registration has one application owner and one route declaration. It may have one mount context. Exposure requires a known effective prefix, including the supported empty prefix, and the exposed operation has one owning registration, method, and mounted path template. A route declaration can exist before an application registration is known. | CQ-013, CQ-016 |
| Handler and input | An asserted handler binding uses a handler reference present in the applicable route, registration, or method scope. Where an operation links to an entry segment, the segment's callable matches a concrete handler binding in that context. Handler links, inputs, and contract responses remain optional. The source checker decides applicability where scopes override or qualify a binding. | CQ-013, CQ-014, CQ-016 |
| Path order and guard truth | Each segment has at most one enclosing callable, leading call site, immediate continuation, declared outcome, and data-access handoff. A known call-site owner agrees with the segment's callable. Guard truth can be absent. The same guard cannot be both true and false on one segment. A continuation cycle would make a selected trace unordered. Repeated syntax in a loop can be represented by different segment occurrences. | CQ-014–CQ-016 |
| Call and target resolution | One written target per call site and at most one named caller. An asserted binding has one reference, one callable, one level, and pinned evidence. A selected segment can keep zero bindings, a declared interface, an implementation, or one of each. Each selected binding agrees with the written reference of its leading call. | CQ-015, CQ-016 |
| Data-access handoff | A handoff has one owning segment and one binding. It must use that segment's selected implementation binding. A selected trace records its first supported handoff only. A resolved logging target or a declared interface can be recorded as its own finding and supplies no handoff by itself. | CQ-015, CQ-016 |
| Evidence and other typed links | Each source span identifies one revision. A finding's evidence and its linked findings for module relations use the same repository and revision. Different checked revisions can coexist in a graph as separate findings. Other typed links remain optional and repeatable where they have no stated count. | CQ-013–CQ-016 |

Unknown, missing, and inapplicable values can remain absent. A supported false branch uses `requires guard false` explicitly. A malformed supplied value, contradictory local guard polarity, or an asserted relation whose required participants are unavailable is invalid. The validator does not infer a negative assertion from omission.

## Reproduce the checks

From the repository root, use the toolchain recorded in the [development record](development.md#local-verification-tools).

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/backend/validation.json --stage 6
```

The manifest retains a resolved graph, a legal partial graph, and a malformed synthetic graph alongside the representative examples. The partial graph covers absent and incomplete mount contexts and both an unknown and an interface-only call target. The malformed graph checks eight intended violations covering registration, method syntax, status range and datatype, guard polarity, binding cardinality, line order, and endpoint type.

Run the integrity query with the same asserted ontology and data. For the cross-node negative probe, overlay the intentionally corrupt relations on the resolved data. That overlay passes SHACL so the query is the independent check for its joins.

```bash
backend_module=packages/ontology/backend
for probe in resolved partial; do
  sparql --data="$backend_module/ontology.ttl" \
    --data="$backend_module/fixtures/constraints-$probe.ttl" \
    --query="$backend_module/queries/relationship-integrity-violations.rq" --results=JSON
done
sparql --data="$backend_module/ontology.ttl" \
  --data="$backend_module/fixtures/constraints-resolved.ttl" \
  --data="$backend_module/fixtures/constraints-invalid-joins.ttl" \
  --query="$backend_module/queries/relationship-integrity-violations.rq" --results=JSON
```

The expected violation set is empty for `resolved` and `partial`. The overlay expects the following exact set. Full competency tests on representative fixtures follow in Step 7.

| Focus in the synthetic graph | Integrity rule |
|---|---|
| `apiOperation` | `http-handler-reference` |
| `rootOperation` | `http-entry-binding` |
| `wrongReference` | `selected-binding-reference` |
| `duplicateBinding` | `selected-binding-level` |
| `wrongCaller` | `path-caller` |
| `falseHandoff` | `handoff-binding` |
| `accepted` | `handoff-order` |
| `cycleA`, `cycleB` | `path-cycle` |
| `mixedEvidence` | `mixed-evidence-revision` |
| `wrongRevision` | `linked-evidence-revision` |
