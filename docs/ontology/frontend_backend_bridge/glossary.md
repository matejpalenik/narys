# Glossary for the frontend–backend bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 3 proposal. Term IDs are local to the bridge. These entries describe the intended meaning and use of the terms. Classes, properties and validation rules follow in later steps.

**Scope** — Follow a selected browser request to the first receiving HTTP operation and its entry handler when source supports them. See the [approved questions](development.md#competency-questions), [reuse plan](development.md#step-2--consider-reuse) and [source register](development.md#source-register).

## Worked cases

| Case | What the graph can say |
|---|---|
| Pinned Narys setup | The admitted **Generate starting map** path can send `POST /api/workspaces/{workspaceId}/setup`. The app context and route source identify the exported `POST` handler in `@narys/app`. The handoff can cite the request, registration and app context. S04–S06, S08. |
| Native DOM destination withheld | Keep the same request, its `POST` method, `config.setupUrl` expression and pinned call site. The destination and receiver remain unresolved. S07. |
| Same route in two applications | Both apps can register the same method and path in the same source revision. Only the operation in the supported receiving application is eligible. If that application's registration evidence is withheld, the destination pattern stays known and the receiver remains unresolved. This is the planned comparison in CQ-022. |
| Known operation with an unresolved entry handler | A supported registration can identify the receiving operation while leaving its concrete callable open. The handoff can link to the operation. Handler details follow the backend's evidence. S02. |

## Term register

| ID | Term | Working meaning | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-001 | HTTP handoff | Source-supported connection from a particular outbound HTTP request to a particular registered HTTP operation in the applicable receiving application context. | The pinned setup request can reach the Narys POST operation under the checked configuration. Execution and response outcomes are separate facts. | CQ-020–CQ-022 |
| TERM-002 | Handoff scope | The source revisions, selected browser path, and any supported receiving application context to which the assessment or handoff applies. | The admitted setup path supplies the request. The source pin identifies the checked code. Another application in the same revision has its own registrations. | CQ-020–CQ-022 |
| TERM-003 | Receiving application context | Source-supported serving or routing context that connects the request destination to the backend application whose registration applies. | The Narys page and app configuration support interpreting the root-relative request within the Narys application. The deployed host can remain unknown. A backend mount context explains how a route is exposed inside that application. | CQ-020, CQ-022 |
| TERM-004 | Eligible receiving operation | A known HTTP operation whose application context, method and effective route pattern fit the selected request under the checked dispatch evidence. | A POST registration with the same path in another application remains visible as its own operation. It is outside this request's eligible set. Eligibility describes an existing backend operation in relation to a request. | CQ-020, CQ-022 |
| TERM-005 | Receiver resolution | Evidence status for identifying the receiving HTTP operation for a known request within the selected scope. | A receiver can remain unresolved because the destination is unknown or because the applicable registration is missing. In each case keep the known request and leave the resolved handoff absent. | CQ-020–CQ-022 |
| TERM-006 | Handoff evidence role | The part of a proposed or supported match that a pinned span establishes. | Request source establishes method, target or control flow. Route source establishes the receiving registration or handler. App source establishes the context that makes the registration applicable. A span can support more than one role. | CQ-020–CQ-022 |
| TERM-007 | Receiving entry handler | The role of the backend callable bound to handle requests matching the receiving HTTP operation when the backend evidence establishes the binding. | The `POST` export is the receiving entry handler in the Narys positive case. The browser's form handler starts the originating path. | CQ-020 |

## Reused vocabulary

The approved modules retain their definitions and IRIs. The glossary uses these terms at the bridge boundary. See the [frontend ontology](../frontend/ontology.ttl) and the [backend ontology](../backend/ontology.ttl). S01–S02.

| Owner | Terms and attributes | Use in the answer | CQ |
|---|---|---|---|
| Frontend | Web frontend, User action, Outbound HTTP request, Written request destination, Resolved request destination, Destination resolution | Identify the initiating action and known request. Retain the request method, written destination, and any source-supported address or pattern separately. | CQ-020–CQ-022 |
| Backend | HTTP backend application, Route registration, Mount context, HTTP operation, HTTP handler reference, Target binding | Identify the registration for the receiving app. Keep the operation's matched method and effective mounted path with its registration. Follow the backend binding to the handler when supported. | CQ-020, CQ-022 |
| Shared identifiers | Behavior path, Guard condition, Callable, Call site, Source revision, Source span | Retain the selected path and relevant conditions, callable and invocation identities, and pinned source coordinates. | CQ-020–CQ-022 |

## Answer wording

| Wording | Meaning in this bridge |
|---|---|
| Destination resolved | The frontend can establish an address or pattern in its context. Receiver resolution still needs the applicable backend registration. |
| Receiver resolved | The bridge can identify the applicable HTTP operation. A concrete entry handler uses the backend's own binding evidence. |
| Receiver unresolved | The assessment leaves the receiving operation open. Keep the supported request facts and show the evidence gap. Omission alone leaves the assessment unknown. |
| Same path | The route or destination patterns can agree while the operations belong to distinct applications. Retain the registered app and operation identities. |
| Can reach | Display wording for a supported HTTP handoff. Its scope and pinned evidence remain available behind the edge. |

The match compares the frontend's outbound method to the operation's matched method. The method properties retain their separately owned meanings. The bridge scope defers downstream backend behavior and request-field mapping. S01–S02, S09.
