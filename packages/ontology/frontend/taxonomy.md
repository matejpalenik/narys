# Class hierarchy for the standalone web frontend module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Approved in Step 4. This projection describes the [approved class snapshot](validation-reports/run-QHKpjt/approved-ontology.txt), version `0.1.0-draft.1`, version IRI `urn:uuid:aeecf458-a3ff-4594-a44e-84fcf8bfb449`. The identifiers and class descriptions follow the [approved glossary](glossary.md) and [reuse plan](development.md#step-2--consider-reuse).

## Asserted hierarchy

The eight local classes and the six shared classes each have the implicit OWL superclass `owl:Thing`. The interaction, request, and evidence groups organize the vocabulary for reading. Application ownership, event binding, and destination resolution describe associations between those classes. Those associations belong to the relationships step.

## Local classes

Identity notes explain how to distinguish occurrences in the approved examples. Identity keys and validation rules follow in Step 6. The evidence spans for the Narys case are in the [source register](development.md#source-register).

| Class and IRI | Glossary basis | Identity in context | Example and boundary |
|---|---|---|---|
| Web frontend · `urn:uuid:c3daf803-e311-4621-b31d-3e7a64c10848` | TERM-001 | Application source scope at the checked revision. | The Narys workspace interface. The displayed app name alone can be shared by unrelated applications. |
| User interface element · `urn:uuid:2312272e-d7f3-4058-9744-c9d658670d18` | TERM-002 | Source-defined element in its application and interface context. | The setup form and its submit button are distinct. A reusable button declaration can appear in more than one context. |
| User action · `urn:uuid:81a4a842-2926-4a4e-add5-bfb5aa1556d6` | TERM-003 | Source-described interaction and its applicable interface context. | Submitting the setup form is a defined interaction. An individual submit event at runtime would have its own evidence. |
| Event handler binding · `urn:uuid:0869a3aa-8891-48af-a6a6-10cda8fa19e6` | TERM-004 | Binding occurrence, event, interface context, and designated callback. | The form's `onSubmit` association selects the inline callback. The callback's invocation of `configureArea` is a call site. |
| Outbound HTTP request · `urn:uuid:c95264a7-75cb-41f1-984c-d3bbb705a24e` | TERM-005 | Source-supported request construction and applicable behavior path at the checked revision. | The setup path reaches the `fetch` call with method `POST`. A receiving route has its own HTTP operation identity. Two paths can reach one written call with different methods or destinations. |
| Written request destination · `urn:uuid:6f407842-dadb-4765-b107-d0c6ca1b1fd0` | TERM-007 | The expression occurrence supplying the target in its source context. | The Narys string concatenation with `workspaceId`, or the native comparison's `config.setupUrl`. The same text can occur at independent request sites. |
| Resolved request destination · `urn:uuid:884a7d61-1341-45a8-9d5c-0ebb282eb496` | TERM-008 | Address or address pattern with the applicable resolution context. | Narys source can establish the relative pattern `/api/workspaces/{workspaceId}/setup`. Evidence of an absolute host or of the receiving server operation is a separate matter. |
| Outbound request input · `urn:uuid:3ac58240-af39-426f-b478-ff86bd82e859` | TERM-009 | The request and a particular contribution in its request location. | The trimmed repository path contributes the JSON body field `path`. The workspace identifier contributes a URL path segment. A field named `path` in another request has its own context. |

## Shared declarations

These six class IRIs are reused from the [software ontology](../software/ontology.ttl) in the offline composition; frontend no longer redeclares them.

| Shared class and IRI | Glossary basis | Frontend example |
|---|---|---|
| Behavior path · `urn:uuid:a9026693-3623-46f8-82cd-5bd4d597b7bb` | TERM-011 | The part of the setup interaction where the non-blank input reaches the request. |
| Guard condition · `urn:uuid:622fcae8-bcb4-48b9-a6d7-a505e32d64d3` | TERM-012 | The type and trimmed-value check decides whether the path reaches the setup callback. |
| Callable · `urn:uuid:ccbcb801-8a62-46da-9ad1-02435b70ac16` | TERM-013 | The inline form callback and the separate `configureArea` helper. |
| Call site · `urn:uuid:bbe5eaaf-513f-4f04-acac-224d898608cd` | TERM-014 | The written `fetch` invocation, which can remain visible with an unresolved destination. |
| Source revision · `urn:uuid:6ffdb784-c1e2-4c6d-bde8-1c647ed101d2` | TERM-015 | The exact Narys commit supplying the front-end evidence. |
| Source span · `urn:uuid:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40` | TERM-016 | The form binding and the request construction occupy different source ranges. |

## Vocabulary for the next steps

- **Request method** (TERM-006) supplies a property of the outbound request. The backend method property has the registered HTTP operation as its subject.
- **Destination resolution** (TERM-010) qualifies the evidence about a request target. A path pattern can be established while an absolute host remains unknown. A written target can also remain available without any resolved destination.
- The frontend and backend describe opposite sides of a possible handoff. A separate bridge establishes their correspondence using the applicable destination and registration evidence.
