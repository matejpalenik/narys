# Class hierarchy for the standalone HTTP route-based backend module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 4 class model approved. The [working OWL ontology](ontology.ttl) retains these class definitions. The [approved glossary](glossary.md) supplies the term references. The [development record](development.md#step-4--define-classes-and-hierarchy) explains the class decisions.

**Approved class version** — [OWL snapshot](validation-reports/run-6ulM5r/approved-ontology.txt), `0.1.0-draft.1`, version IRI `urn:uuid:a3e204ab-824f-4a67-8ea9-ac7b15828f83`.

## Asserted hierarchy

```text
Operation input
└── HTTP request input

Declared outcome
└── Declared HTTP response

Written callable reference
├── HTTP handler reference
└── Written call target reference
```

Every HTTP request input supplies data to an operation through HTTP. Every declared HTTP response describes an outcome at an HTTP boundary. Both types of written references designate a callable, with the distinction coming from their route or invocation context. The other classes have only the implicit OWL superclass `owl:Thing`. The table sections organize the classes for reading.

## Class boundaries

The identity notes describe how to distinguish examples in context. The class axioms establish membership and inheritance. Identity keys and constraints follow in the facets step. All examples are illustrative.

### HTTP entry and interface

| Class / IRI | Glossary basis | Identity in context | Example | Boundary example |
|---|---|---|---|---|
| HTTP backend application<br>`urn:uuid:ff5b909f-5251-4503-b6ee-4e978044b250` | TERM-001 | Source identity of the application setup at the checked revision. | The application that registers the files blueprint. | A deployed process or an individual request. |
| Route declaration<br>`urn:uuid:5ff18b92-09a6-4799-b0f3-b788be05245f` | TERM-002 | Declaration occurrence in its source scope at the checked revision. | A Flask view decorator or Fastify route options for `POST /files`. | The same declaration can be registered under several prefixes. |
| Route registration<br>`urn:uuid:db99b7f3-cd37-47bf-be6d-85dfebed2e72` | TERM-003 | Application and particular registration occurrence for the declaration in context. | The files route registered through the `/api` blueprint mount. | An imported or declared route with no supported application binding. |
| Mount context<br>`urn:uuid:eb3bb806-4c85-47c9-bd0b-fd990b869b27` | TERM-004, TERM-005, TERM-006, TERM-022 | Application and applicable mounting chain at the checked revision. | A blueprint registration that contributes `/api` to `/files`. | The text `/api` by itself can occur in unrelated registrations. |
| HTTP operation<br>`urn:uuid:b01c6130-7f50-4012-b216-e81f8fb96b74` | TERM-007, TERM-008 | Application, registration context, and method at the checked revision. Preserve any further source-supported dispatch distinction. | `POST /api/files` and `GET /api/files` are separate operations. | The route fragment `/files` alone leaves a mounted operation unresolved. |
| HTTP handler reference<br>`urn:uuid:f972d371-82b9-4e8f-b7a2-e94b979f0fd1` | TERM-002, TERM-009, TERM-016 | Designation occurrence in the route declaration or registration. | The identifier `createFile` in `handler: createFile`. | The `createFile` function definition is a callable. A written call to it has a separate role. |
| HTTP request input<br>`urn:uuid:36b3b89a-d0f7-499c-94f6-bb576f0dd22a` | TERM-010, TERM-022 | HTTP operation and the particular input as identified within its request location. | `filename` in a request body. | An internal filename default can affect the path independently of the request. |
| Declared HTTP response<br>`urn:uuid:a645cc37-c14a-4f56-b814-c21e3b8dd96c` | TERM-012, TERM-022 | Operation and contract response declaration or path outcome site in context. | The handler's `400` response on the missing-filename path. | A helper's string return is an intermediate value. A received response message is a runtime occurrence. |

### Source-defined behavior

| Class / IRI | Glossary basis | Identity in context | Example | Boundary example |
|---|---|---|---|---|
| Operation input<br>`urn:uuid:ea555054-a41a-4cf6-8d16-8b7935b2170d` | TERM-010 | The operation and particular input declaration or binding in context. | The file name provided to an operation. | A file name computed from internal state is an internal value. |
| Guard condition<br>`urn:uuid:622fcae8-bcb4-48b9-a6d7-a505e32d64d3` | TERM-011 | Check occurrence and applicable condition in the selected behavior context. | The missing-filename check that selects a rejection path. | An expression that logs the filename without influencing the selected path. |
| Declared outcome<br>`urn:uuid:097bbaf6-17a5-4492-95c2-d9a7aa61ca4b` | TERM-012 | Operation and particular declaration or outcome site in context. | Rejection after input validation, with the HTTP-specific detail recorded as a response. | One runtime result from invoking the operation. |
| Behavior path<br>`urn:uuid:a9026693-3623-46f8-82cd-5bd4d597b7bb` | TERM-013 | Entry context, checked revision, and sequence of decisive steps and branch choices. | Validation passes and the handler reaches the data-access call. | A URL path pattern is matching input. An unordered set of calls supplies no execution path. |
| Callable<br>`urn:uuid:ccbcb801-8a62-46da-9ad1-02435b70ac16` | TERM-009, TERM-017, TERM-018 | The callable declaration or symbol in its defining scope at the checked revision. | A handler function, inline callback, or named interface method. | A written reference to a callable has its own occurrence. An interface method can be identified while its implementation remains unresolved. |
| Call site<br>`urn:uuid:bbe5eaaf-513f-4f04-acac-224d898608cd` | TERM-014 | The invocation occurrence in its enclosing source context at the checked revision. | One `repo.save(file)` expression. | A second invocation can name the same callee and still be a distinct call site. |
| Written callable reference<br>`urn:uuid:96016e91-2710-4441-a385-2e2ec9f191d7` | TERM-015, TERM-016 | Reference occurrence and its source context, including the receiver context where relevant. | `repo.save` at an invocation or `createFile` in a route handler field. | The expression can remain identifiable with an unresolved target. |
| Written call target reference<br>`urn:uuid:7a751fd7-59e8-423c-9689-ccea9c664d53` | TERM-015 | Reference occurrence in the context of a particular call site. | The target expression `repo.save` in `repo.save(file)`. | Assigning `repo.save` to a variable can supply binding evidence elsewhere without being this reference occurrence. |
| Target binding<br>`urn:uuid:e1f3d99c-5980-45b4-9dd3-2b210b5d0f3c` | TERM-016, TERM-017, TERM-025 | Reference, identified callable, and applicable binding context at the checked revision. | A dependency configuration and its use establish the callee on a selected path. | Matching names supply no binding. An interface binding can be supported while implementation resolution remains open. |
| Data-access handoff<br>`urn:uuid:22737591-e94a-4cbb-a935-49a861d56d48` | TERM-018, TERM-019 | Selected path, call site, and supported target in the relevant context. | A guarded direct client call or a supported delegation to persistence. | A resolved logging-only call or a write whose target and responsibility are still unresolved. |

### Source evidence

| Class / IRI | Glossary basis | Identity in context | Example | Boundary example |
|---|---|---|---|---|
| Source revision<br>`urn:uuid:6ffdb784-c1e2-4c6d-bde8-1c647ed101d2` | TERM-020 | Repository and immutable revision identifier. | The commit checked to resolve an application mount. | A moving branch name can refer to several revisions over time. |
| Source span<br>`urn:uuid:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40` | TERM-021, TERM-026 | Revision, file identity, and range in that file. | A guard range in a handler file, or the mount registration range in another file. | A span can be recorded even when it supplies only part of the evidence for a claim. |

## Distinctions for the next step

- Registration connects a route to an application context. The source can express declaration and registration on the same line. Application ownership, mount context, and handler binding remain relationships between the relevant concepts.
- An HTTP entry point can lead to a behavior path. The path uses the same classes for guards, call sites, and bindings whether it reaches persistence directly or through a service. This supports reuse of the behavior vocabulary when another entry style is modeled.
- The callable can serve as an HTTP handler, an interface target, or the implementation responsible for data access in a particular path. These responsibilities depend on source-supported connections. The data-access handoff represents the relevant point in the path. SQL statement and table effects are in the separate SQL module.
- A route fragment or written callable reference can survive incomplete evidence. When an interface method resolves and its implementation remains unknown, keep the known interface and its evidence. A resolved logging target has a different outcome for the data-access question.
- HTTP method, route fragment, mounted path template, HTTP status code, input location, and unresolved state remain vocabulary for the property and facet steps. Existence of a source span alone gives no binding or effect.

## Inferred hierarchy

HermiT is used to check coherence and identify unexpected entailments. The asserted hierarchy above is the authored model.
