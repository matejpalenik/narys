# Validation rules for the standalone web frontend module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 6 proposal. [Approved relationship contract](validation-reports/run-W5gwbx/approved-relationships.txt) · [OWL ontology](ontology.ttl) · [SHACL shapes](shapes.ttl) · [Validation manifest](validation.json)

The same browser request can remain visible even when its destination is unknown. A known request has a source-backed invocation. The destination qualifier records what the source analysis established about the target.

## Destination states

| What the source analysis establishes | Qualifier | Resolved destination edge |
|---|---|---|
| Target assessment is absent | Omit the qualifier | Absent |
| Target assessed with insufficient evidence | `unresolved` | Absent. Keep the written expression when available. |
| Address or pattern relative to a browser or configured context | `resolved-relative` | Exactly one. Record the address and its context. A host may still be unknown. |
| Complete HTTP(S) target or template with a supported authority | `resolved-absolute` | Exactly one. Record the address and its context. Parameters can still be variable. |

The resolved destination uses a string to preserve templates such as `/api/workspaces/{workspaceId}/setup`. The shape checks coarse address form for the chosen qualifier and rejects unencoded whitespace. Source verification establishes the actual address, variable substitutions, configured base, and applicable branch. A relative reference can be empty if the source establishes its meaning. CQ-018 and CQ-019. [URL and HTTP references S09–S10](development.md#source-register)

## Cardinality and value rules

| Subject | Stated values and counts | Questions |
|---|---|---|
| Web frontend, interface element, user action | Element, action, binding, and path links are optional and repeatable. An action can have more than one applicable event binding and more than one selected path. | CQ-017 |
| Event handler binding | At most one event type, target element, and bound callable per occurrence. When analysis finds the binding or registration but leaves some details open, keep the known details and evidence. | CQ-017 |
| Behavior path and guard | At most one leading call site and one immediate continuation per selected segment. Guard links and request links can repeat. The same guard cannot require both truth values on one segment. A segment cannot both initiate and skip the same request. Each named guard has one expression. | CQ-017, CQ-018 |
| Callable and call site | At most one name per callable and one caller per call site. A callback can be anonymous. Caller identity can remain unknown. | CQ-017, CQ-019 |
| Outbound HTTP request | Exactly one request call site. At most one method, one written destination and one resolved destination. Inputs are optional and repeatable. A known method is a case-sensitive HTTP token. A missing method can remain open. | CQ-018, CQ-019 |
| Written and resolved destinations | A written destination has one expression. A resolved destination has one address string and one context. | CQ-018, CQ-019 |
| Request input | Exactly one location. At most one field name and one source expression. The location is an evidenced role such as JSON body or URL path. An unnamed input can omit its name. | CQ-018 |
| Source span and revision | A span has one revision, one path, and one start and end line. Lines are positive, one-based, inclusive `xsd:integer` values. A revision has one repository identifier and one revision identifier. | CQ-017–CQ-019 |

All literal fields in this table use `xsd:string` except the line numbers. Text fields require a non-whitespace character, with the relative address exception above. There is no method enumeration. Support for extension methods follows HTTP token syntax. [RFC 9110 §9.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.1)

## Identity, evidence and validation

- Use a named IRI for each modeled occurrence. Keep the Step 5 identity rules. For example, two request contexts can share one call site and differ in method or target. A key, disjoint class axiom, or equality rule is unnecessary for these questions.
- Supply one or more pinned spans for each frontend claim or participant instance. Each claim's spans use one repository and immutable revision. The participants linked by a frontend relationship must agree on those coordinates. Duplicate revision IRIs can carry matching coordinates. Findings from different revisions can coexist as separate occurrences in one graph.
- Check that a selected path continuation has no cycle. The same code in a later segment can have a separate occurrence. The shape checks the selected trace. The underlying application can have loops.
- Check the asserted frontend graph with its schema. SHACL Core checks named and typed participants, counts, datatypes, local evidence and destination states. SHACL-SPARQL checks revision consistency and continuation cycles. The OWL model retains its approved open-world semantics. [W3C SHACL Core and SHACL-SPARQL](https://www.w3.org/TR/2017/REC-shacl-20170720/)
- Omitted data can represent a missing, unexamined, or inapplicable value. A false branch or a skipped request requires its own relationship and source evidence. Source review checks that each span supports the claim and that its repository and coordinates exist. The backend applies its own shape set to its own data. A future bridge can validate joins across modules.

## Reproduce the checks

Use the [existing offline toolchain](../sql_database/development.md#local-verification-tools) from the repository root.

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/frontend/validation.json --stage 6
```

The [resolved probe](fixtures/constraints-resolved.ttl) covers both target scopes and a branch that skips the selected request. The [partial probe](fixtures/constraints-partial.ttl) covers unresolved and unassessed destinations and a binding with an unknown handler. The [invalid probe](fixtures/constraints-invalid.ttl) and [report query](queries/constraint-violations.rq) check the intended violations. The probes use synthetic data. Step 7 covers the representative graphs and exact competency answers.
