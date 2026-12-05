# Glossary for the standalone web frontend module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 3 draft. Term IDs are local to this glossary. The frontend vocabulary is proposed. Shared terms retain the definitions and identifiers of the approved backend release. Class hierarchy, formal properties, and validation rules follow in later steps.

**Scope** — Source-defined browser interactions and the outbound HTTP requests they can initiate. See the [approved questions](development.md#competency-questions), [reuse plan](development.md#step-2--consider-reuse), and [source register](development.md#source-register).

## Worked examples

| Case | Expected description |
|---|---|
| Narys workspace setup at the pinned revision | The **Generate starting map** control submits the setup form. The form's submit binding reaches `configureArea`, which cancels the default form submission. An entered path that remains non-blank after trimming passes to the setup callback. That path can send `POST /api/workspaces/{workspaceId}/setup` with the selected path in the JSON body. Preserve the relative path pattern and its variable segment when the host is unknown. S02–S03, S08–S10. |
| Stopped path in Narys | If the handler receives a value that trims to an empty string, it does not invoke the setup callback. The trace can show the form action, its handler, and the guard that stops the path before the request. S02, S08. |
| Native browser comparison, proposed fixture | A native form binds a `submit` listener with `addEventListener`. Its callback cancels default submission, checks the input, and can call `fetch`. The same vocabulary describes the action, binding, guard, and request. S08–S10. |
| Withheld destination, proposed comparison | The native listener's request call still establishes `POST` after the destination configuration is withheld. Preserve the call site and the written destination, such as `config.setupUrl`. The resolved destination field is absent. CQ-019, S09–S10. |

## Interaction

| ID | Term | Working definition | Example or boundary | CQ | Disposition |
|---|---|---|---|---|---|
| TERM-001 | Web frontend | Source-defined application that supplies the browser interface and behavior within the scope under analysis. | The Narys workspace interface supplies the setup interaction. The same text or selector can name controls in different frontend applications. S02. | CQ-017, CQ-018 | Local candidate |
| TERM-002 | User interface element | Source-defined part of the browser interface through which a user can supply input or initiate an action. | The setup form and its submit button are distinct elements. The form receives the `submit` event. S02, S08. | CQ-017 | Local candidate |
| TERM-003 | User action | Source-described interaction through the interface that can start a selected browser behavior path. | Submitting the setup form is the action. The button label identifies one way to initiate it. A source-described action represents a possible interaction. S02, S08. | CQ-017, CQ-018, CQ-019 | Local candidate |
| TERM-004 | Event handler binding | Source-supported association through which an event on an interface element can invoke a given callable in the relevant context. | A framework `onSubmit` attribute and a native `submit` listener can establish this association. In Narys the registered inline callback calls `configureArea`. The binding and that call site are distinct facts. S02, S08. | CQ-017 | Local candidate |

## Outbound request

| ID | Term | Working definition | Example or boundary | CQ | Disposition |
|---|---|---|---|---|---|
| TERM-005 | Outbound HTTP request | Source-described HTTP request that the selected browser behavior can initiate under its applicable conditions. | The setup path reaches the `fetch` call. A captured message would describe a particular execution. The receiving HTTP operation has its own identity in the backend module. S03, S07, S09–S11. | CQ-018, CQ-019 | Local candidate |
| TERM-006 | Request method | HTTP method the source establishes for the outgoing request. | The configured method of the setup request is `POST`. A supported API default can also establish a method. The backend's matched method describes the receiving operation. S03, S07, S09–S10. | CQ-018, CQ-019 | Candidate attribute using HTTP semantics |
| TERM-007 | Written request destination | Expression or literal in source that supplies the request target. | The setup helper concatenates a fixed prefix, the encoded workspace identifier, and `/setup`. A written `config.setupUrl` expression remains available when the configuration is missing. S03, S09–S10. | CQ-018, CQ-019 | Local candidate |
| TERM-008 | Resolved request destination | Target address or address pattern established by the available source in an identified browser or configuration context. | A known relative pattern can preserve `{workspaceId}` and the relative scope. An absolute target also needs a known base. A later bridge uses the destination to identify an applicable backend registration. S03, S07, S09–S10. | CQ-018, CQ-019 | Local candidate |
| TERM-009 | Outbound request input | Source-described data contribution to a request that matters to the selected browser behavior. | The trimmed repository path becomes the JSON `path` field. The workspace identifier contributes a path segment. The receiving operation may validate or transform the same data in its own context. S02–S03, S07, S09–S10. | CQ-018 | Local candidate |
| TERM-010 | Destination resolution | Evidence qualifier that records how much of the target the available source establishes for a known request. | Source can establish a path pattern even with a variable segment. An unavailable destination configuration can leave the target unresolved. Preserve the method and written expression in that case. S03, S09–S10. | CQ-018, CQ-019 | Candidate qualifier |

## Shared behavior and evidence

The definitions and IRIs below come from the [pinned backend model](development.md#source-register). The frontend examples show where each approved shared term applies.

| ID | Term and canonical IRI | Approved definition | Frontend example | CQ |
|---|---|---|---|---|
| TERM-011 | Behavior path · `urn:uuid:a9026693-3623-46f8-82cd-5bd4d597b7bb` | Source-supported route through the relevant control flow that explains one selected behavior. | The setup form has a request-producing path and a stopped path. S02–S03, S07. | CQ-017, CQ-018, CQ-019 |
| TERM-012 | Guard condition · `urn:uuid:622fcae8-bcb4-48b9-a6d7-a505e32d64d3` | Source-defined predicate whose result controls whether the relevant behavior can reach a call or outcome. | The check on the type and trimmed value of the path controls whether the setup callback runs. S02, S07. | CQ-017, CQ-018 |
| TERM-013 | Callable · `urn:uuid:ccbcb801-8a62-46da-9ad1-02435b70ac16` | Identifiable program element that can be invoked in the source model. | The inline form callback and the `configureArea` function are separate callables. The event handler is a role the bound callback has in this flow. S02, S07. | CQ-017, CQ-018 |
| TERM-014 | Call site · `urn:uuid:bbe5eaaf-513f-4f04-acac-224d898608cd` | Identifiable source occurrence that expresses an invocation. | The `fetch` invocation remains identifiable when its destination is unknown. S03, S07. | CQ-017, CQ-018, CQ-019 |
| TERM-015 | Source revision · `urn:uuid:6ffdb784-c1e2-4c6d-bde8-1c647ed101d2` | Exact repository source version used as evidence for an analysis. | Each Narys example refers to the same repository commit in the source register. S02–S03, S07. | CQ-017, CQ-018, CQ-019 |
| TERM-016 | Source span · `urn:uuid:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40` | Identified portion of a source file at a particular revision. | Cite the form registration, guard, and request construction at their respective positions. S02–S03, S07. | CQ-017, CQ-018, CQ-019 |

## Aliases and ambiguous terms

| Wording | Preferred meaning |
|---|---|
| Click, submit, handler | Use **user action** for the interaction under study, `submit` for the event type, **event handler binding** for its association with a callable, and **callable** for the code element. A button can initiate form submission while the form owns the binding. |
| Path | Use **behavior path** for control flow, **request destination** for a network target or pattern, and **outbound request input** for the repository path string sent in the body. |
| Request, route, endpoint | Use **outbound HTTP request** for potential browser behavior and **HTTP operation** for the source-defined server registration under study in the backend module. The future bridge provides the connection when supported. |
| No request, unresolved destination | The blank-input branch stops before the request call. A known request with an unresolved destination preserves the call and its supported fields. |
| UI component, browser execution | Use **user interface element** for the source-defined participant needed by the selected action. The selected behavior path carries the browser context. Rendering lifecycle and framework-specific module boundaries belong to later work. |
