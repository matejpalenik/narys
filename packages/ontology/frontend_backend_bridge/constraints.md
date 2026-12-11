# Validation rules for the frontend–backend bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 6 proposal. [Approved relationship snapshot](validation-reports/run-1OMRcA/approved-relationships.txt) · [OWL ontology](ontology.ttl) · [SHACL shapes](shapes.ttl) · [Validation manifest](validation.json)

A receiver assessment keeps the known request and the browser path that can initiate it. A resolved assessment also identifies the receiving operation and its application. An unresolved assessment keeps any supported application context and available evidence. The absence of an assessment leaves receiver resolution unknown.

## Assessment fields

| Field | Cardinality and type | Purpose |
|---|---|---|
| Assessed request and selected browser path | Exactly one named `Outbound HTTP request` and one named `Behavior path`. | Identify the existing frontend occurrences. |
| Receiver resolution | Exactly one `xsd:string`, either `resolved` or `unresolved`. | Record the outcome of this assessment. The frontend retains its own destination resolution. |
| Receiving application and application-context evidence | An unresolved assessment can have zero or one named `HTTP backend application`. A resolved assessment requires one. Any stated application needs one or more context spans. Context spans require an identified application. | Retain a supported app identity when its registration is missing. |
| Receiving operation and its evidence | A resolved assessment requires one named `HTTP operation` and one or more receiving-operation spans. An unresolved assessment supplies neither. | Use the applicable registration to identify a real receiver. A concrete handler can stay open. |
| Request evidence | One or more source spans in every assessment. | Show the known browser path or invocation and its available request facts. |
| Unresolved receiver detail | At most one nonblank `xsd:string` when unresolved. | Explain the gap when the assessment can identify it. The unresolved state remains valid when evidence cannot narrow the cause. |
| Source span | A named `Source span` with one named revision, one nonblank file path and positive one-based inclusive `xsd:integer` coordinates. Start is at most end. The revision has one nonblank repository identifier and one revision identifier. | Keep evidence in its owning source context and make each span inspectable. |

Use a named IRI for the assessment. Identity follows the request, selected path and scope of checked evidence. Two assessments of the same request can coexist when their scopes differ. The OWL model retains the approved type implications and open-world semantics. SHACL checks the submitted data's counts and types.

## Check that the supplied facts fit together

| Check | Rule |
|---|---|
| Selected browser path | Start from the selected path of a user action. The path or a supported continuation must reach the assessed request through the frontend's sending relationship. A stopped branch supplies no sending path. |
| Receiving registration | For a resolved outcome, the stated application must own a registration that exposes the stated operation. An identical route in a second application supplies a different operation. |
| Request method and target | For a resolved outcome, the outbound method and the operation's matched method must agree. The frontend must supply a resolved destination and the backend an effective mounted path. |
| Evidence pins | Match repository and revision values. Request evidence must match the request or call pin. Context evidence must match the request or receiving app pin. Operation evidence must match the operation or the registration that exposes it in the assessed application. |

Validate frontend facts with the frontend shapes and backend facts with the backend shapes. Then apply the bridge shapes to the asserted assessment graph with the participant facts from those scopes and the pinned class declarations. OWL reasoning runs separately. The bridge checks recorded registration ownership, required facts, and the relationship between their evidence pins. Source review establishes that the cited text supports the method, application context, and route-pattern match under the relevant routing rules. A shared revision or a matching path string supplies no proof of application identity.

## Reproduce the checks

Use the [pinned offline toolchain](../sql_database/development.md#local-verification-tools) from the repository root.

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/frontend_backend_bridge/validation.json --stage 6
```

The [resolved probe](fixtures/constraints-resolved.ttl) includes an identical route in a second application and leaves the concrete entry handler open. The [partial probe](fixtures/constraints-partial.ttl) retains the known request with a missing destination, with missing application context, or with an identified app whose registration is withheld. The [invalid probe](fixtures/constraints-invalid.ttl) and [report query](queries/constraint-violations.rq) require the exact rejection findings. These fixtures are synthetic. Step 7 covers the pinned Narys case, the native DOM comparison, and the exact bridge answers.
