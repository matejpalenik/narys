# Class hierarchy for Background Work and Events

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Approved in Step 4. This projection describes the [approved class snapshot](validation-reports/run-ryOtOs/approved-ontology.txt), version `0.1.0-draft.1`, version IRI `urn:uuid:b26b6217-78d6-43d6-9fbf-e48d4634b265`. The [approved glossary](glossary.md) and [source register](development.md#source-register) supply terms and examples.

## Asserted and inferred hierarchy

The 14 local classes and the two shared source evidence classes each have the implicit OWL superclass `owl:Thing`. The table groups related meanings by lifecycle order for reading. A delivery can carry an event, a receipt can contribute to a trigger, and an attempt can use a lease. These are associations between individuals.

An event can contribute to the trigger for a particular path. A work item keeps its identity when it becomes eligible for retry. A published effect can reference an output. The schema declares these classes and reuses the approved evidence declarations. Step 5 will define how to express the associations.

## Local classes

Identity here describes how to distinguish referents in context. Source evidence can describe possible occurrences and records in an authored scenario. On its own it establishes the coded conditions, while an observed occurrence needs its own evidence.

| Class and IRI | Glossary basis | Example and boundary | CQ |
|---|---|---|---|
| Trigger · `urn:uuid:a3dabb2d-1beb-48b2-8499-615ddfcaeb16` | TERM-001 | Successful setup allows starting-map admission. An initialized workspace with a due scan can be eligible without an event delivery. A qualifying event can contribute to one trigger and be irrelevant to another path. S04, S08–S09. | CQ-033, CQ-035 |
| Event · `urn:uuid:af312ac6-8a57-4f34-a7b8-a9601b3c1133` | TERM-002 | A qualifying GitHub push can arrive in a delivery. Repeated transmissions can describe the same occurrence. If the event identity is unknown, the supported delivery facts can stand on their own. S08–S09, S14. | CQ-035 |
| Delivery · `urn:uuid:34570361-4f9e-4a86-b902-cfecdb890f5f` | TERM-003 | An incoming webhook request conveys an event to the Narys receiver. Repeated transmissions may carry the same delivery identifier or event information under the applicable protocol. S08–S09, S14–S15. | CQ-035 |
| Receipt · `urn:uuid:c8167424-cf60-4928-9f0d-286824cff421` | TERM-004 | The Narys store can retain one qualifying receipt for duplicate deliveries in the configured scope. An HTTP acknowledgement describes the response, and the receipt can wake discovery under separate conditions. S08–S09. | CQ-035 |
| Work definition · `urn:uuid:d9273206-731a-4a22-86f1-ef4f21a5c718` | TERM-005 | Generate a starting map, analyze an integration, or delete event properties for supplied teams. The workspace, interval or team list select an individual unit of work. S05–S07, S10, S17. | CQ-033, CQ-034, CQ-035, CQ-036 |
| Work item · `urn:uuid:b66a5ef5-bd04-4fa3-99c1-b897ff2d2181` | TERM-006 | A starting-map job for one configured area, one discovered integration interval for analysis, or one scheduled activity invocation. A retry of that item and a separate scheduling of the same inputs are different cases. S04–S05, S09–S11, S17–S18. | CQ-033, CQ-034, CQ-035, CQ-036 |
| Work admission · `urn:uuid:a83e1a9e-d2f3-44fc-929c-02da6fc96339` | TERM-008 | Persisting setup can enqueue a starting-map job. A patch-gated workflow branch can schedule a Temporal activity. Recording a webhook receipt can wake discovery, while recording an integration interval admits separate analysis work. S04, S08–S10, S17. | CQ-033, CQ-035 |
| Work handler · `urn:uuid:f90b9cdc-6b7a-4421-be3e-a81f7a53e441` | TERM-010, handler participant | The starting-map worker handles work from its configured store. The decorated PostHog activity handles a scheduled cleanup. A particular deployed process, principal or execution has a different identity. S05–S07, S17. | CQ-033, CQ-034, CQ-035 |
| Worker binding · `urn:uuid:0d087e12-c94f-4de1-9f8e-15b6cbb6434c` | TERM-010 | Narys wiring and work-store consumption establish a starting-map handler binding. The PostHog schedule names its activity handler. If target evidence is withheld, the schedule and any independently known handler can still appear in the graph. S05, S17. | CQ-033, CQ-034, CQ-035 |
| Work attempt · `urn:uuid:0f1ab048-5dec-4f20-9803-8b8bd4207fda` | TERM-011 | Reclaiming an expired starting-map job begins a new attempt on the same item. A branch scan and the analysis it can lead to handle distinct items. Temporal retries can start another activity task execution. S05, S09–S11, S18. | CQ-034, CQ-035, CQ-036 |
| Execution lease · `urn:uuid:bf91ab70-c2b7-4c2e-b2fd-d2b91f8f9e0e` | TERM-013 | The Narys writer checks lease token and validity before it commits. A retry can acquire a different lease. The selected PostHog heartbeat settings provide evidence of heartbeat behavior only. S05–S06, S11–S12, S17. | CQ-034, CQ-036 |
| Retry policy · `urn:uuid:e41c047d-5446-4a1a-9279-9e0ed110af90` | TERM-014 | Narys caps the merge analysis retry delay. The PostHog scheduling operation references a configured Temporal policy. A next-eligible time is an application of a rule in a particular case. S05–S06, S11, S17–S18. | CQ-034 |
| Work output · `urn:uuid:64c7f9a2-7c64-48dc-89df-53a40ca2246e` | TERM-016, output as candidate | A checked comparison refers to one before/after interval. It can remain a candidate if writer evidence is missing. The same result can be referenced by a supported publication without acquiring a new result identity. S07, S09–S10, S12. | CQ-035, CQ-036 |
| Published effect · `urn:uuid:3895cbc9-3e10-4031-b57e-caab34c26353` | TERM-017 | A stored comparison and advancement of the current map are independently supportable effects. The writer can retain the comparison while it schedules a retry. The selected Temporal activity can return normally without a separate published result. S06, S10, S12, S17. | CQ-035, CQ-036 |

## Shared evidence classes

| Class and IRI | Use |
|---|---|
| Source revision · `urn:uuid:6ffdb784-c1e2-4c6d-bde8-1c647ed101d2` | Exact repository version used as evidence. The revision a Narys job analyzes is part of its input scope. |
| Source span · `urn:uuid:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40` | Portion of a source file at that revision. Different spans can support the schedule, handler association and retry policy. |

The two classes and seven evidence properties retain the exact approved declarations from the [backend ontology](../backend/ontology.ttl). The standalone schema can use them directly. A web route, transaction, or worker credential keeps its owning module when future composition needs it.

## Lifecycle terms used as qualifiers

| Glossary term | Use at the next steps |
|---|---|
| Work input scope · TERM-007 | Describe the inputs of a selected item or admission. A workspace and revision, a tracked branch and frontier, and a set of team IDs are different kinds of input. |
| Eligibility · TERM-009 | Describe a condition on which work can be taken up. Source can establish that a scan is due while its next actual attempt is unknown. |
| Claim · TERM-012 | Describe acquiring authority to make an attempt in the implementation that exposes a claim. The claim path and its conditions can be traced with the attempt and, where supported, its lease. A refused claim can be described even when no new attempt begins. |
| Attempt outcome · TERM-015 | Describe how the selected attempt can end under its conditions. Keep a documented retry, a refused publication, and a reported runner status distinct. |
| Output candidate · TERM-016 | Describe a work output in a scenario where a supported publication is pending, unresolved or refused. Its result identity can persist across that boundary. |

Worker binding is a supported association. In the withheld-binding comparison, the work admission, its inputs and its retry policy remain available. A checked output likewise remains available to inspect if a publication link lacks support. Step 5 will define how to encode those records and partial links. Step 6 will define their validation.
