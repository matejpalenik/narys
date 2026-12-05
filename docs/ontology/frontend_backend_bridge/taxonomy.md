# Class hierarchy for the frontend–backend bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 4 proposal. Class projection of [the authored ontology](ontology.ttl), version `0.1.0-draft.1`, version IRI `urn:uuid:9f2ce4da-97e4-4b1a-9412-e0d2a261ae5b`. [Approved glossary snapshot](validation-reports/run-prqs8l/approved-glossary.txt) · [Approved competency questions](development.md#competency-questions)

## Bridge-owned class

| Class and IRI | Meaning and identity | Example and boundary |
|---|---|---|
| Receiver assessment · `urn:uuid:996b4660-60d7-49b6-b35f-ce30bcadc1a6` | A source-scoped finding about whether the available evidence identifies a registered HTTP operation that can receive a particular outbound HTTP request. Its identity follows the known request and the scope and evidence considered. | The pinned Narys case can identify the receiver. The native DOM case with its configuration withheld can record an unresolved result for its known request. A raw request, route declaration, or path-and-method comparison supplies no assessment by itself. |

`Receiver assessment` has the implicit superclass `owl:Thing`. It applies to resolved and unresolved assessments. These are outcomes of checking the available evidence. They require no class hierarchy. A changed evidence scope can support another assessment of the same request. The request keeps its frontend identity in both.

## Membership and examples

| Case | What the class represents |
|---|---|
| Narys setup, receiver established · CQ-020 | The assessment identifies the operation that can receive the setup POST within the checked Narys application context. The backend's supported binding can identify the entry handler. |
| Native DOM, destination withheld · CQ-021 | The assessment can record that the receiver is unresolved for the same known request. The frontend keeps the method, written destination and call site. The assessment supplies no resolved handoff. |
| Identical routes in two applications · CQ-022 | An assessment checks the receiver in the applicable app scope. The other app's operation keeps its independent identity. With the applicable registration withheld, the known request can retain its destination pattern and have an unresolved receiver. |
| Applicable operation established, concrete handler open · S02 | A source-supported operation can receive the request in the checked context. The backend binding determines how much entry handler detail the graph can show. |

## Placement of the glossary terms

| Glossary term | Where it belongs |
|---|---|
| HTTP handoff (TERM-001) | The source-supported connection described by a resolved receiver assessment. It supplies the basis for the canvas wording “can reach.” Step 5 defines its participant links and evidence requirements. |
| Handoff scope and receiving application context (TERM-002, TERM-003) | Qualify the assessment by the selected path, pinned source and any supported receiving application context. The receiving application uses the existing backend identity. |
| Eligible receiving operation (TERM-004) | The role of an existing backend `HTTP operation` under the checked evidence. |
| Receiver resolution (TERM-005) | The evidence outcome expressed by a receiver assessment. The same kind of finding can carry either outcome. The absence of an assessment alone leaves its outcome unknown. |
| Handoff evidence role (TERM-006) | Describes what a reused `Source span` establishes for the assessment. |
| Receiving entry handler (TERM-007) | Role of the shared `Callable` identified through the backend's binding evidence. |

## Reused classes

The [pinned frontend ontology](../frontend/ontology.ttl) owns the originating action, request, and destination classes. The [pinned backend ontology](../backend/ontology.ttl) owns the application, registration, receiving operation, and its handler binding. The two modules already share the approved IRIs for `Behavior path`, `Guard condition`, `Callable`, `Call site`, `Source revision`, and `Source span`. The bridge's working composition includes those released vocabularies. Its authored ontology adds only the local class and its annotations.
