# Validation rules for Background Work and Events

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 6 proposal. The [SHACL Core shapes](shapes.ttl) validate the asserted data for the [approved relationship model](validation-reports/run-Nbpd0N/approved-ontology.txt), version `0.1.0-draft.2`. The [relationship contract](relationships.md) owns the source facts and context each link needs.

## Datatypes and cardinality

| Value or record | Requirement | Reason |
|---|---|---|
| Lifecycle records and object links | The subject and any asserted target are named IRIs with the applicable classes explicitly present in the validation graph. Every local lifecycle record cites at least one pinned source span through the generic evidence property or a local evidence role. | An inspectable record needs a source location. Explicit participant types keep malformed edges visible on asserted data. |
| Work input | Zero or more `xsd:string` values on a work admission or item. Write one role and a nonblank expression or value per entry as `role: expression or value`. Supply scope evidence. | Repositories can supply their own input roles. A partial input list stays useful, and the same role can have several evidenced inputs. |
| Conditions, rules, outcomes and gaps | Use nonblank `xsd:string` values when known. Several conditions or outcome details can describe the same selected path. Keep the source's Boolean grouping where it matters. | A fixed list of framework statuses would hide different semantics. The next eligibility expression retains its source units and clock basis, or uses an explicitly authored scenario value. |
| Attempt item and ordinal | An attempt can name at most one work item and have at most one ordinal. An ordinal is an `xsd:integer` of zero or greater in the source's counting convention. | The identity of a particular attempt is independent of its mutable item state. An unknown ordinal can remain absent. |
| Worker binding | Each asserted binding has exactly one item and one handler. Cite path, scope and target evidence. When an attempt uses a binding, the binding must apply to the same item as the attempt. | A binding record represents a supported association in one dispatch context. Independent bindings can cover multiple supported dispatch contexts. |
| Execution lease | A lease record has scope and transition evidence for the grant of authority. The link from an attempt to a lease needs scope evidence for that association. An attempt can have zero or more supported leases. | The module works with scheduler-managed dispatch and with locally leased work. The evidence supports any named lease separately. |
| Retry | An admission or item can retain a configured retry policy with target evidence. A link from an attempt to a retry policy needs the attempt's item, path and transition evidence. The policy clock, units, bounds and outcome conditions come from the cited code or declaration. | Configuration, the selected retry path, and the next attempt can each be known independently. |
| Work output and publication | A production link needs scope and transition evidence. An attempt-to-effect link needs path and transition evidence. A published effect has one destination description and its own path, scope, target and transition evidence. It can name supported outputs, and a state-only effect can omit them. | A checked result should stay inspectable if a writer or destination cannot be resolved. Each effect is scoped to the destination and conditions it establishes. |
| Source span | Exactly one source revision, file path, start line and end line. Paths are nonblank strings. Lines are `xsd:integer`, start at one, and can be equal. The end line must be at least the start line. | A precise source coordinate can support one or more evidence roles. |
| Source revision | Exactly one nonblank `xsd:string` repository identifier and one revision identifier. | The repository and revision together locate the cited source. The identifier format follows its repository. A revision analyzed by the work belongs to its input scope. |

Object links and text values can be absent or repeat unless the table specifies a bound. The shapes require the applicable evidence roles when a lifecycle link or assertion is present. Useful evidence includes decoding and provenance for an event in a delivery, acceptance and deduplication for a receipt, a guard and scope for eligibility, and both the discovered scope and the recording transition for follow-on admission. A generic citation supports inspection. A required role needs its own asserted link. The same span can support several roles.

## Partial records and refusals

| Case | Conforming representation |
|---|---|
| Unresolved handler | Keep the supported admission, selected inputs, configured policy and an unresolved detail about the handler linkage. An independently known handler can retain its evidence. |
| Unresolved discovery | Keep the known receipt and any supported eligibility link. Follow-on analysis admission needs evidence for the exact discovery result and its use by the writer or scheduler. |
| Unresolved publication | Keep the known attempt, checked output and gap. A published effect requires its destination and the evidence roles that support publication under the selected conditions. |
| Evidenced refusal | Record the outcome and transition evidence for the selected refused path. An attempt that loses its lease can retain the historical attempt-to-lease link. |
| Mechanism inapplicable or question unassessed | A workflow can omit delivery, lease or publication records where the mechanism does not apply. Record a gap when evidence is missing for a specific assessed association. An absent edge leaves the graph open on unassessed behavior. |

## Validation boundary

The SHACL run uses the asserted union of the schema and selected fixture. Profile and reasoner checks run separately. The OWL declarations keep the meanings approved in Step 5. Cardinality and value rules apply to records offered to the source-analysis consumer. They introduce no OWL equality, disjointness or universal lifecycle axioms.

Use the application and source evidence to reconcile identities across records. For an asserted attempt binding, the shapes compare the exact asserted work item identifiers. The shapes check evidence role presence and coordinate structure. Source inspection must establish that cited spans actually support each assertion, including which repository and path apply, which guard can pass, and whether an outcome is conditional. Step 7 will test those distinctions against the pinned cases.

The [authored conforming probe](fixtures/constraints-valid.ttl) exercises incomplete records and a resolved publication. The [invalid probe](fixtures/constraints-invalid.ttl) exercises missing handler and effect evidence, a binding for the wrong item, a retry without an item, and malformed values, endpoints and line ranges. The [report query](queries/constraints-invalid-expected.rq) requires the intended result for each malformed case.
