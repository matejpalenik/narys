# Class hierarchy for the auth–backend bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Approved Step 4 class model. Class projection of the [reviewed ontology](validation-reports/run-3eJKgH/approved-ontology.txt), version `0.1.0-draft.1`, version IRI `urn:uuid:c9eef15d-0119-4094-a003-1b1f011657bf`. [Approved glossary snapshot](validation-reports/run-1t23R4/approved-glossary.txt) · [Approved competency questions](development.md#competency-questions)

## Bridge-owned class

| Class and IRI | Definition | Superclass |
|---|---|---|
| Auth handoff assessment · `urn:uuid:d25134cd-cf1f-486b-bb98-6af70e25103e` | Source-scoped finding about whether the available evidence links a particular use of a request identity lookup or permission check on a selected HTTP behavior path to its auth binding or gate. | `owl:Thing` (implicit) |

An assessment concerns one candidate use in the scope of a registered operation, its handler, the selected path and the pinned revision. Assessments for different uses on the same path can carry separate evidence. A changed evidence set can support a new assessment of the same use. The underlying operation, path and auth entities retain their identities. This defines the conceptual scope of the finding. Formal keys and cardinality are for later steps.

The session lookup and permission check require the same kind of finding. Their roles identify different target types. Resolved and unresolved describe the evidence available for a finding. Those distinctions need no subclasses at this checkpoint.

## Membership and examples

| Case | What the class represents |
|---|---|
| Admitted Narys setup path · CQ-030 | The path supports one assessment linking the request-header lookup to its auth binding and a separate assessment linking `WorkspaceCommands.configure` to the concrete workspace authorization gate. |
| Origin-rejected path · CQ-031 | The path can support a session lookup assessment. Its origin guard and declared HTTP `403` explain the early return using backend facts. There is no candidate permission-check use on this selected path. |
| Gate reached and session missing · CQ-031 | A supported permission-gate handoff can coexist with the gate's session-denial branch. The denial is the outcome of the gate under the scenario. |
| Target withheld · CQ-032 | The admitted path and reported permission-check use can remain assessable when the concrete access implementation is withheld. The gate association is unresolved. The supported session handoff remains independent. |
| Matching method and path in a second application · CQ-032 | The second app owns its registered operation and path. Matching route text supplies no assessment of an auth use in that app. |

## Placement of the glossary terms

| Glossary term | Where it belongs |
|---|---|
| Handoff scope · TERM-001 | Context for an assessment using the already-owned source, backend and path identities. |
| Session handoff and permission-gate handoff · TERM-002, TERM-003 | The two uses a supported assessment can describe. Keep their assessments and targets separate. |
| Forwarded context · TERM-004 | Details of the inputs carried into the assessed lookup or permission check. |
| Handoff resolution · TERM-005 | Evidence result for the assessed connection. Auth retains its separate session or principal binding status and authorization outcome. |
| Handoff evidence role · TERM-006 | What a reused `Source span` establishes for the assessment. |
| Return before the gate · TERM-007 | A selected backend behavior path and its declared response, with source support for the early exit. |

## Reused classes

The [pinned backend ontology](../backend/ontology.ttl) owns the application, registration, HTTP operation, handler, behavior path, call, binding, guard and response. The [pinned auth ontology](../auth/ontology.ttl) owns request identity binding, application session, principal, authorization gate and protected operation. The schemas share the existing `Source revision` and `Source span` IRIs. The authored bridge adds its own assessment class. Offline composition includes both owner schemas at their approved hashes.
