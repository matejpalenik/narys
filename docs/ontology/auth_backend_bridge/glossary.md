# Glossary for the auth–backend bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 3 proposal. Term IDs are local to the bridge. The entries describe vocabulary for the approved questions. Classes, relationships and validation rules follow in later steps.

**Scope** — Follow a selected backend HTTP operation path to its request identity lookup and, where supported, its authorization gate. See the [approved questions](development.md#competency-questions), [reuse plan](development.md#step-2--consider-reuse) and [source register](development.md#source-register).

## Worked cases

| Case | What the graph can say | Basis |
|---|---|---|
| Admitted setup command | The registered `POST /api/workspaces/{workspaceId}/setup` in `@narys/app` can look up the request session and reach the concrete `WorkspaceAccess.authorize` gate via `WorkspaceCommands.configure`. The gate receives the session ID or null, workspace ID, repository ID and requested `configure` permission. A passing decision with maintainer role permits the command to continue. | CQ-030, CQ-031. S04–S08. |
| Origin rejected | Request-service creation reaches the session lookup before the origin check. The selected path uses the origin guard to return HTTP `403` before invoking the configure command. | CQ-031. S05–S07. |
| Auth lookup finds no session | The supported lookup and permission-gate handoffs can both be present on the command path. When the request has no session, the command passes null and the reached gate takes its session-denial branch. | CQ-030, CQ-031. S05–S08. |
| Gate target withheld | Preserve the operation, handler, session handoff and any supported call and forwarded context. The gate association stays unresolved. A known policy from the auth module can still be inspected on its own. | CQ-032. Authored control withholding the implementation binding in S06. |
| Matching method and path in a second application | Each registration remains associated with its own application. The matching HTTP method and mounted path supply no evidence that the second app uses the workspace gate. | CQ-032. Authored comparison under DEC-002. |

## Term register

| ID | Term | Working meaning | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-001 | Handoff scope | The source revision, registered backend operation in its owning application, handler and selected behavior path to which a handoff or its assessment applies. | The two setup paths share an operation and handler. The second application in the comparison has its own registered operation even when its method, mounted path and revision match. S03–S05. | CQ-030, CQ-031, CQ-032 |
| TERM-002 | Session handoff | Source-supported link from the selected backend path to the auth request identity binding used by its session lookup. | Request headers reach `auth.api.getSession` when the route creates request services. The handoff can be supported while the auth-side session or principal association remains unresolved. S05–S06. | CQ-030, CQ-031, CQ-032 |
| TERM-003 | Permission-gate handoff | Source-supported link from the selected backend path to the concrete authorization gate that can evaluate the forwarded context for the protected operation. | The admitted setup path reaches the injected workspace access implementation requesting `configure`. The handoff describes invocation of the check. Auth supplies the conditions and possible outcomes. S05–S09. | CQ-030, CQ-031, CQ-032 |
| TERM-004 | Forwarded context | Source-defined inputs carried from the request or derived along its path and supplied to the selected lookup or permission check. | Headers feed the session lookup. The session ID or null, workspace ID and repository context reach the gate. The command supplies the permission. Preserve which values or expressions go where. Concrete runtime identity and credential values are outside scope. S05–S07. | CQ-030, CQ-031, CQ-032 |
| TERM-005 | Handoff resolution | The evidence status of the link from the selected backend path to a particular auth binding or gate, assessed separately for each proposed handoff. | With the injected access implementation link withheld, the permission-gate target remains unresolved and the supported session handoff remains visible. More evidence about the auth policy alone cannot establish the call. S02, S05–S08. | CQ-030, CQ-032 |
| TERM-006 | Handoff evidence role | The part of a proposed or supported link that a pinned span establishes. | Registration context, path selection and order, forwarded input, call site and target binding can each need different spans. One span can serve several roles. A source location alone identifies where to inspect. S03–S09. | CQ-030, CQ-031, CQ-032 |
| TERM-007 | Return before the gate | A selected backend path that reaches a declared HTTP response before the pertinent authorization check is invoked. | The origin-rejected path returns HTTP `403` before calling `configure`. Evidence for the return and path order supports this wording. A missing target binding on the admitted path supports an unresolved handoff. S05–S07. | CQ-031, CQ-032 |

## Reused vocabulary

The bridge uses the approved terms with their existing definitions. See the [backend ontology](../backend/ontology.ttl) and the [auth ontology](../auth/ontology.ttl). S02–S03.

| Owner | Approved labels | Use | CQ |
|---|---|---|---|
| Backend | `HTTP backend application`, `Route registration`, `HTTP operation`, `Callable`, `has HTTP handler binding`, `has HTTP method`, `has mounted path template` | Identify the registered operation and the handler selected in that application. | CQ-030, CQ-032 |
| Backend | `Behavior path`, `Guard condition`, `Declared HTTP response`, `HTTP request input`, `Call site`, `Written call target reference`, `Target binding` | Keep the request inputs, branch and response with the selected path. Trace calls and applicable target bindings. | CQ-030, CQ-031, CQ-032 |
| Auth | `Request identity binding`, `Application session`, `Principal`, `has binding resolution` | Identify the request lookup and separately report the supported session or principal association. | CQ-030, CQ-031, CQ-032 |
| Auth | `Authorization gate`, `Protected operation`, `Protected resource`, `Authorization condition`, `Access role`, `has requested permission`, `has authorization outcome` | Show the gate's protected behavior and scope, and which conditions and decisions auth can explain for the selected scenario. | CQ-030, CQ-031, CQ-032 |
| Shared evidence terms | `Source revision`, `Source span`, `has source evidence`, `is at source revision` | Pin claims to the repository revision and relevant file and lines. The evidence role explains what each span establishes. | CQ-030, CQ-031, CQ-032 |

## Aliases and ambiguous wording

| Wording | Preferred term or distinction |
|---|---|
| Endpoint, route, path | Use **HTTP operation** for the registered entry and **mounted path template** for the URL pattern. Use **behavior path** for the selected route through guards, calls and returns. |
| Auth lookup, session check | Use **session lookup** for the request-context mechanism and **request identity binding** for its auth-side entity. The reached permission gate may evaluate session validity as one of its conditions. |
| Auth check, policy, gate | Use **authorization gate** for the concrete check and **permission-gate handoff** for the evidence-backed link from the selected path. A policy description alone identifies no calling path. |
| Resolved, denied, skipped | Use **resolved** or **unresolved** for handoff evidence. Use the existing auth outcome for a gate's allow or denial under a supported scenario. Use **return before the gate** for an evidenced exit from the selected path. An omitted assessment supplies no status. |
| Session missing or unresolved | A null session ID is a value on a supported path. An unresolved auth binding is a gap in support for the association to a session or principal. An unresolved bridge handoff is a gap in support for the link to the auth binding or gate. |
| Allowed, setup succeeded | **Allowed** describes the gate decision under stated conditions. The command also requires maintainer role to proceed. Setup, publication and job creation are outside this bridge's scope. |
| Reaches, forwards, returns, supports | Working verbs for following a selected path to a lookup or gate, describing data passed along that path, identifying an exit, and explaining what a span establishes. Formal property decisions are deferred. |
