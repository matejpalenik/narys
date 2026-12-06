# Glossary for the standalone API backend module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 3 draft. The numbered entries are vocabulary candidates. Term IDs are local to the backend glossary. The headings group terms by the questions they help answer. Formal classes, properties, and identity rules follow in later steps.

**Scope** — Source-defined HTTP operations and the relevant request-handling path through the first supported data-access call site at a pinned revision. See the [approved questions](development.md#competency-questions) and [source register](development.md#source-register). The examples are illustrative.

## Worked example

A files route declares `POST /files` and its registration supplies the prefix `/api`. In the synthetic example, the registered operation is `POST /api/files`. The handler reads `filename`, returns `400` when it is missing, and can reach creation and its declared success response when the input passes the guard.

| Source case | What the vocabulary lets Narys say |
|---|---|
| Flask blueprint or Fastify route plugin | Both can supply the route declaration and mount information through different source constructs. The application, method, mounted path template, and handler answer the same question in either framework. S06–S07. |
| Direct and layered data access | One handler calls the database client directly. The other reaches a persistence operation through a service. Both paths can reach a data-access handoff, with their own call sites and applicable conditions. |
| Logging behind a familiar name | A `FileRepository.save` implementation only logs the request in the example. Show the supported call and its behavior. The path has no supported data-access handoff. |
| Mount or target binding withheld | Keep the `/files` route fragment when the mount is unknown. Keep the written `repo.save(...)` call and its guard when the implementation is unknown. Each gap leaves the corresponding resolved claim absent. |

## Application and HTTP registration

| ID | Term | Working definition | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-001 | Backend application | Source-defined application that owns the HTTP dispatch context under examination. | Two applications can each register `POST /api/files`. A deployed process is a separate concern. S01, S06–S07. | CQ-013 |
| TERM-002 | Route declaration | Source declaration that defines part or all of an HTTP request match and supplies or refers to its handler. | A Flask view decorator or Fastify route options can specify `/files` and a method. A declaration can be reused across registrations. S06–S07. | CQ-013, CQ-016 |
| TERM-003 | Route registration | Binding of a route declaration to the request dispatch configuration of an application. | A blueprint or plugin can register a set of routes. A route declared directly on the app can obtain its binding in the same statement. S06–S07. | CQ-013, CQ-016 |
| TERM-004 | Mount context | Registration context that determines how a route's local path is exposed. | A registered prefix of `/api` can contribute to the mounted path. Registration on the app can establish that no prefix applies. An unavailable registration leaves the context unresolved. S06–S07. | CQ-013, CQ-016 |
| TERM-005 | Route fragment | Path or path template declared locally for a route before applying its mount context. | The route fragment `/files` remains visible when the mount is unknown. S06–S07. | CQ-013, CQ-016 |
| TERM-006 | Mounted path template | Path pattern that the application uses to match a route after applying the supported mount context. | `/api/files` is the template for a fixed path. `/api/files/{id}` describes a pattern and `/api/files/42` is one concrete path. S06–S07, S10. | CQ-013, CQ-016 |
| TERM-007 | HTTP method | HTTP token that specifies the request's intended semantics. | `POST` and `GET` at the same mounted path describe separate operations in the approved case. S05, S10. | CQ-013 |
| TERM-008 | HTTP operation | Method-specific request handling exposed by a route in an application and registration context. | `POST /api/files` is an operation when its registration is supported. Preserve the declaration separately when the mounted operation remains unresolved. S01, S05–S07, S10. | CQ-013, CQ-016 |
| TERM-009 | Request handler | Code entry point bound by the registration to handle matching requests. | It can be a function, method, or inline callback. A declared handler reference can be visible even when the implementing code is unavailable. S01, S06–S07. | CQ-013, CQ-014, CQ-015, CQ-016 |

## Request behavior

| ID | Term | Working definition | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-010 | Request input | Data from the HTTP request that the relevant path accepts, inspects, or uses. | `filename` can come from the request body. A path parameter, query parameter, or header can also supply an input. An input may appear in a validator declaration or in the handling code. S03, S10. | CQ-014 |
| TERM-011 | Guard condition | Source-defined check whose result controls whether the relevant path can reach a response or call. | Missing `filename` selects the `400` exit in the example. The path that reaches creation has passed the check. A code branch or a configured validator can establish the condition. S01, S03, S11–S12. | CQ-014, CQ-015 |
| TERM-012 | Declared HTTP response | Outcome described by source for a request or path, including the HTTP status when the source establishes it. | An explicit `400` return can support a path-specific outcome. An API description listing `400` supports a contract outcome. A claim tying it to missing `filename` also needs evidence for the guard and exit. S03, S05, S10. | CQ-014 |
| TERM-013 | Request-handling path | Source-supported sequence through dispatch, guards, calls, and outcomes that explains the selected behavior. | The rejection path exits before creation in the example. The accepted path can reach persistence. A path describes behavior under its conditions at the checked revision. S01, S03, S11–S12. | CQ-014, CQ-015, CQ-016 |

## Calls, data access, and source evidence

| ID | Term | Working definition | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-014 | Call site | Location in code where the caller expresses an invocation. | Two written calls to the same target are separate sites. An unresolved binding can leave the call site visible. S03, S11–S12. | CQ-015, CQ-016 |
| TERM-015 | Written target reference | Expression at a call site used to designate its target. | In `repo.save(file)`, keep `repo.save` and the relevant receiver context. The same text can bind to different implementations. S03, S11–S12. | CQ-015, CQ-016 |
| TERM-016 | Target binding | Source-supported correspondence between a reference and its target in the relevant context. | An import, assignment, or dependency configuration can help establish which implementation a caller can reach. Preserve the applicable condition when the binding is conditional. S01, S03, S11–S12. | CQ-013, CQ-015, CQ-016 |
| TERM-017 | Callee | Callable identified as the target of an invocation under the applicable binding. | A reference can resolve to an interface method while its implementation remains unresolved. A bound logging implementation can be a callee. S03, S11–S12. | CQ-015, CQ-016 |
| TERM-018 | Data-access operation | Operation with source-supported responsibility for reading or changing stored data, directly or through a supported delegation. | A direct client call or a bound persistence operation can have this role. A `FileRepository.save` callee that only logs the request lacks this role in the example. S03, S08–S09. | CQ-015 |
| TERM-019 | Data-access handoff | Point on the relevant request-handling path where a call site invokes the first operation supported as responsible for the data access under study. | Keep the upstream path, the call site, applicable condition, and the bound operation. A handler can enter data access directly or after several calls. SQL statement and table effects belong to a later composition step. S01, S03–S04. | CQ-015, CQ-016 |
| TERM-020 | Source revision | Exact version of the repository source used to support a fact. | The commit identifies the code version used to resolve the mount and call. A branch name can change which version it refers to. S01. | CQ-013, CQ-014, CQ-015, CQ-016 |
| TERM-021 | Source span | Identified portion of a source file at the checked revision. | Use the registration, guard, return, or call site span that supports the particular fact. One path can require spans from several files. S01, S11, S15. | CQ-013, CQ-014, CQ-015, CQ-016 |

## Attributes, qualifiers, and relationship words

| ID | Term or wording | Meaning and example | CQ |
|---|---|---|---|
| TERM-022 | Prefix, input location, status code | Preserve what the source supplies about the mount, where an input comes from, and the HTTP status declared for an outcome. For example, `/api`, request body, and `400` describe different parts of the example. S05–S07, S10. | CQ-013, CQ-014, CQ-016 |
| TERM-023 | Registers, mounts, handles | An application registers a route in a context. A mount contributes to the exposed path. A bound handler handles the matching request. The source can express these facts in one statement or across files. S01, S06–S07. | CQ-013, CQ-016 |
| TERM-024 | Reads input, checks, reaches, returns | Describe which input the path uses, the condition it evaluates, and the call or response it can reach. Preserve each outgoing path's condition when it matters to the answer. S03, S11–S12. | CQ-014, CQ-015 |
| TERM-025 | Calls, delegates to, binds to | Use `calls` for invocation, `delegates to` when the source supports passing responsibility, and `binds to` for supported target resolution. Keep call sites inspectable when a resolved binding is absent. S01, S03, S11–S12. | CQ-013, CQ-015, CQ-016 |
| TERM-026 | Supported by, unresolved | A fact is supported by decisive pinned source spans. An unresolved mount, handler, or target preserves the known source fragment and identifies the missing binding or context. Leave the corresponding resolved claim absent. S01, S15. | CQ-013, CQ-014, CQ-015, CQ-016 |

## Aliases and ambiguous terms

| Wording | Preferred term or distinction |
|---|---|
| Route, endpoint | Use **route declaration** for a definition in source, **route registration** for its binding into an application, and **HTTP operation** for the exposed method-specific behavior. |
| Server, API, controller | Use **backend application** for the source-defined dispatch owner and **request handler** for the bound entry point. Framework, process, and architectural role are separate meanings. |
| Router, blueprint, plugin | Preserve the framework term in the evidence. Use **route declaration**, **route registration**, or **mount context** for the relevant function of the construct. |
| Path | Use **route fragment** or **mounted path template** for URL matching and **request-handling path** for control flow. |
| Response, result | Use **declared HTTP response** for the source-defined API outcome. A return value in a helper can be part of the path that leads to the response. Runtime response messages and SQL execution results have separate meanings. |
| Call stack, downstream operation | Use **request-handling path** for the source-supported sequence, **call site** for the invocation location, and **callee** for the identified target. Use **data-access operation** when the supported responsibility is data access. |
| Service, repository, port, mapper | Preserve these as source names or candidate architectural roles. The baseline uses the same call and binding vocabulary for direct and layered paths. Role recognition belongs to a later pattern module. S04, S08. |
| No match, unknown | An unresolved result leaves a gap in support. In the logging case the call target can be resolved and its inspected behavior classified, with an empty set of supported data-access handoffs for the selected path. Keep that case distinct from missing implementation evidence. |

## Deferred vocabulary

| Area | Boundary |
|---|---|
| SQL statements, effects, and table targets | The [SQL ontology](../sql_database/development.md#competency-questions) owns those meanings. Endpoint-to-table composition uses the separate integration questions CQ-001 through CQ-003. |
| Runtime request, response, and call instances | The baseline describes behavior supported by code at a revision. Runtime observation has its own identity and evidence. S01, S13. |
| Architecture and other protocols | DDD roles, authentication internals, API-to-API workflows, and non-HTTP entry points are deferred under the approved scope. S04, S08, S14. |
