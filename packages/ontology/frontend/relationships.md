# Source-backed frontend relationships

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


Step 5 proposal for [frontend ontology version `0.1.0-draft.2`](ontology.ttl). The contract covers [CQ-017 through CQ-019](development.md#competency-questions). The examples use the pinned form, guard and request in S02–S03. [Source register](development.md#source-register)

## Interaction and control flow

The **Generate starting map** control offers form submission. The form receives the `submit` event and binds the inline callback. The callback calls `configureArea`, which cancels default submission and checks the input type and trimmed value. The path with a true guard can initiate the setup POST. The false branch skips that request. Each path keeps the guard and source needed to explain its outcome. [Pinned source references S02–S03](development.md#source-register)

| Property / IRI | Subject → value | Claim and source check | CQ |
|---|---|---|---|
| has interface element<br>`urn:uuid:05f4804b-063d-483e-9c0e-2a0bb8703db1` | Web frontend → User interface element | Identifies an interface element in the supported frontend context. Use interface composition to place the control or form. A component definition alone supplies no placement. | CQ-017 |
| offers user action<br>`urn:uuid:45f4cdee-c27d-4fe4-b352-d21866f7d681` | User interface element → User action | Identifies an action available through this element in the applicable interface context. Check the control and enclosing form. The submit button offers the action when available. The binding's event target can be the form. | CQ-017 |
| has event handler binding<br>`urn:uuid:bacce174-2737-46d9-91b5-cdd4131129f0` | User action → Event handler binding | Identifies an event handler association applicable to the selected user action. Connect the action to the relevant native registration or framework binding. A callback with a matching name is insufficient. | CQ-017, CQ-019 |
| has event target element<br>`urn:uuid:4b663ce3-b7af-4fe4-9ab7-05be10ab102c` | Event handler binding → User interface element | Identifies the interface element on which the event handler is registered or declared. The Narys form owns the `onSubmit` binding. Use the registration site to identify that form. | CQ-017 |
| has bound handler<br>`urn:uuid:c0c8ae05-672b-4d86-a8ec-2e9cd02cabb9` | Event handler binding → Callable | Identifies the callable designated by the event handler binding. Follow the callback expression to the selected callable. Narys binds the inline callback. `configureArea` is a helper invoked within it. Keep the binding if callable identity remains unresolved. | CQ-017 |
| has browser behavior path<br>`urn:uuid:b854a426-9a9e-407e-9ca8-ef141c3c51b9` | User action → Behavior path | Identifies an entry segment of source-supported behavior that can start from the selected action. Trace relevant control flow from the binding. Keep request-producing and stopped alternatives as distinct paths. An event registration alone supplies no path body. | CQ-017, CQ-018, CQ-019 |
| can initiate outbound request<br>`urn:uuid:95f8800f-a44c-4f68-8c64-2e6b97f11553` | Behavior path → Outbound HTTP request | Identifies an outbound HTTP request that the selected behavior path can initiate under its applicable conditions. Follow the guard, callbacks and request construction. The known `fetch` can remain linked when configuration leaves its address unresolved. | CQ-018, CQ-019 |
| skips outbound request<br>`urn:uuid:30827272-69dd-487d-952f-15662100fde9` | Behavior path → Outbound HTTP request | Identifies a specific outbound request bypassed by the selected path according to the supported control flow. The false input check skips the setup POST. Cite the branch and its continuation or exit. For the stopped Narys case also account for cancellation of default form submission. An absent edge supplies no skip claim. | CQ-017, CQ-018 |

## Request, target and inputs

Give the request its own identity using the checked revision, invocation occurrence and effective request context. Two paths can reach one written call site with different methods or targets. Keep separate request occurrences when those facts differ. Give the written destination the identity of its expression occurrence. Give a resolved destination the identity of its supported pattern and resolution context. Identify an input within its request and request location. Reuse an occurrence only when identity and qualifications match.

| Property / IRI | Subject → value | Claim and source check | CQ |
|---|---|---|---|
| has request call site<br>`urn:uuid:d4e00d11-934c-4aac-8e7d-caba8f10b100` | Outbound HTTP request → Call site | Identifies the invocation that constructs and initiates the request on the supported path. Cite `fetch` or the supported request API invocation. An earlier helper call can explain reachability. Retain the request call site with an unresolved destination. | CQ-018, CQ-019 |
| has written request destination<br>`urn:uuid:94cfcb8a-f683-46e3-b6a9-7f8995ab54ec` | Outbound HTTP request → Written request destination | Identifies the source expression or literal that supplies the request target. Cite the request operand or option. A written `config.setupUrl` remains useful with unavailable configuration. A similar string elsewhere supplies no binding. | CQ-018, CQ-019 |
| has resolved request destination<br>`urn:uuid:a66cc29b-47ba-4f9f-8112-c1a05eb44577` | Outbound HTTP request → Resolved request destination | Identifies an address or address pattern established for the request in its supported context. Resolve the operand using checked values, context and string construction. Narys establishes a root-relative pattern with a variable workspace identifier. Omit the edge when the selected destination lacks support. | CQ-018, CQ-019 |
| has outbound request input<br>`urn:uuid:d29c6af9-ef6a-41c8-803f-b108be68a208` | Outbound HTTP request → Outbound request input | Identifies a source-described contribution to an outbound request. Trace the selected path value to JSON `path` and the workspace ID to a URL segment. A variable read in the handler without a request contribution supplies no edge. | CQ-018 |

| Source supports | Graph records |
|---|---|
| Request with a relative target | Record the written expression, request method, inputs, resolved pattern and evidenced relative context. A concrete host stays unknown without a supported base. |
| Known request with unresolved target | Keep the request, invocation, supported method and written expression. Mark the destination unresolved and leave the resolved-destination edge absent. [CQ-019](development.md#competency-questions) |
| Proven branch that bypasses the selected request | Keep the selected path, guard, exit or diversion evidence, and a skip edge to the selected request. A missing edge by itself leaves reachability unknown. |
| Insufficient evidence to reach the request call | Keep the supported path prefix and evidence gap. A recognizable URL or function name elsewhere in the app supplies no request edge for the selected path. |

| Property / IRI | Subject → value | Claim and source check | CQ |
|---|---|---|---|
| has event type<br>`urn:uuid:2cd4c727-bbe5-440f-be48-f4165541a37d` | Event handler binding → Literal | Identifies the event type that the binding handles. Derive `submit` from the form callback convention or native registration. A click that causes the event leaves the binding's event type unchanged. | CQ-017 |
| has outbound request method<br>`urn:uuid:dfc6f7a2-ed99-41f3-9666-84c873aefd37` | Outbound HTTP request → Literal | Identifies the HTTP method established for this outbound request. Use the literal, traced option, or supported API default. Keep `POST` when target evidence is missing. A receiving route's method alone supplies no fact for this request. | CQ-018, CQ-019 |
| has written destination expression<br>`urn:uuid:ed525d34-13ee-41ca-b83a-c307b7c7d9f9` | Written request destination → Literal | Records the target expression as written in the cited source occurrence. Keep the concatenation or `config.setupUrl` from the invocation. Check it against pinned source. | CQ-018, CQ-019 |
| has resolved destination address<br>`urn:uuid:c98942b5-a3d3-4129-9b3c-14605497a8b7` | Resolved request destination → Literal | Records the address or address pattern established for the destination. Use `/api/workspaces/{workspaceId}/setup` with the variable preserved. Keep the host open when it has no source support. | CQ-018, CQ-019 |
| has resolved destination context<br>`urn:uuid:8bf70094-13ea-433a-a22e-5e4c4c5964ab` | Resolved request destination → Literal | Records the scope in which the resolved address or pattern is supported. State the evidenced scope, such as a browser root-relative target. A deployment base requires its own evidence. | CQ-018, CQ-019 |
| has destination resolution<br>`urn:uuid:0c2555f6-35bc-46d6-9a26-c70192d5ab20` | Outbound HTTP request → Literal | Records how much the available evidence establishes about the target for the request. Distinguish a supported relative pattern from an evaluated but unresolved target. Leave the qualifier unspecified when the target has yet to be evaluated. Step 6 fixes the accepted values and their relation to resolved destinations. | CQ-018, CQ-019 |
| has request input location<br>`urn:uuid:ee5edda6-28cf-44a4-9d76-5c4bd671db14` | Outbound request input → Literal | Identifies where the input contributes to the outbound request. Use the evidenced request position, such as the JSON body or URL path. The browser field's position in the UI is separate. | CQ-018 |
| has request input name<br>`urn:uuid:e1c16e24-6cd8-4759-88e9-0a14ad9e9ec7` | Outbound request input → Literal | Identifies an input by its source-supported field or parameter name in context. Keep `path` for the JSON field and `workspaceId` for the URL segment. Leave anonymous inputs unnamed. | CQ-018 |
| has request input source expression<br>`urn:uuid:cf2d79a5-8b29-4b64-939d-9d702e4cb9bb` | Outbound request input → Literal | Records a source expression that supplies the request input in its applicable context. Cite the expression feeding the request position. Follow `path` back to the trimmed form value when that derivation matters. | CQ-018 |

## Shared behavior and evidence

The ontology reuses canonical property declarations and domain or range axioms from the pinned software foundation for composed OWL checks. The backend method property is specific to registered HTTP operations. A separate bridge can establish which server operation receives a browser request when source supports both ends. [Pinned backend model S07](development.md#source-register)

| Property / IRI | Subject → value | Claim and source check | CQ |
|---|---|---|---|
| requires guard true<br>`urn:uuid:70741495-5273-4c31-ac71-0e33fb7ac328` | Behavior path → Guard condition | Use the true result of the cited non-blank input predicate for the request path. | CQ-017, CQ-018 |
| requires guard false<br>`urn:uuid:6ac6bfb6-e3a3-4eb6-a642-2d392f2fcb24` | Behavior path → Guard condition | Use the false result of the same predicate on the stopped path. Preserve the polarity of the source expression. | CQ-017, CQ-018 |
| has leading call site<br>`urn:uuid:803dc456-d270-4268-8e20-a93edbbe893f` | Behavior path → Call site | Cite the first relevant call in the selected segment. Treat a later request call as its own occurrence. | CQ-017, CQ-018 |
| continues with behavior path<br>`urn:uuid:507db9ce-360b-43ef-bdb4-b52627da2bd5` | Behavior path → Behavior path | Use an immediate continuation where the selected trace needs it. Require source-supported control flow and the applicable binding. | CQ-017, CQ-018, CQ-019 |
| has call site caller<br>`urn:uuid:0ef5db93-f227-4a16-9ee0-595cbd82af9c` | Call site → Callable | Use the callable whose source body contains the invocation. An enclosing caller gives no proof of its target. | CQ-017, CQ-018, CQ-019 |
| has source evidence<br>`urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4` | Resource → Source span | Cite the exact spans that support an element or occurrence, including both sides of bindings when they differ. | CQ-017, CQ-018, CQ-019 |
| is at source revision<br>`urn:uuid:d0027d36-d5e3-4158-a7a7-57a3d9971628` | Source span → Source revision | Scope the span to a single immutable repository revision. | CQ-017, CQ-018, CQ-019 |
| has guard expression<br>`urn:uuid:fa0c9060-da75-4628-8100-7df596839de4` | Guard condition → Literal | Store the cited predicate and use its actual polarity in the path. | CQ-017, CQ-018 |
| has callable name<br>`urn:uuid:6c334868-bb1e-4d44-ade9-e9bf3cc5a6f7` | Callable → Literal | Record the source-supported name when present. An anonymous callback still has identity and evidence. | CQ-017 |
| has repository identifier<br>`urn:uuid:b168aea5-1e31-4b8a-8542-50f23c517198` | Source revision → Literal | Identify the repository that owns the revision. | CQ-017, CQ-018, CQ-019 |
| has revision identifier<br>`urn:uuid:608fcc54-6f93-42c2-909b-8b9d0eb567ff` | Source revision → Literal | Use the immutable source revision. A freely moving branch label is insufficient. | CQ-017, CQ-018, CQ-019 |
| has source path<br>`urn:uuid:32ea5358-8a10-4f3f-8d1e-ad8eac16e832` | Source span → Literal | Use the file path at that revision. | CQ-017, CQ-018, CQ-019 |
| has start line<br>`urn:uuid:20833dcf-0448-40d7-9148-6504c0a3132a` | Source span → Literal | Use the first line of the relevant range. | CQ-017, CQ-018, CQ-019 |
| has end line<br>`urn:uuid:386b7792-45c7-441c-8887-cf9471d53909` | Source span → Literal | Use the last line of the relevant range. | CQ-017, CQ-018, CQ-019 |

## Extraction and display

- Identify interface elements, action and binding occurrences within the checked application context. Keep the event type, target and selected callback together on the binding. Keep distinct bindings when source or context differs.
- Use the selected path as the context of a request or skip edge. Keep source spans on the binding, path, call, request, destination and input as needed for the claim. The supporting spans must establish the participants and the relationship between them. Use separate spans when a cross-file trace depends on a wiring site. Flag missing evidence where the supported trace stops.
- Treat claims as source-supported behavior under the stated conditions. Runtime delivery, success, and a receiving operation require their own evidence. The graph supplies no general inference from a missing edge. OWL domains and ranges give type implications. Required values, allowed forms and integrity checks follow in Step 6.
- A canvas can project `POST /api/workspaces/{workspaceId}/setup` from the method and resolved pattern and open its branch, expression, input and pinned source. For an unresolved destination, show the supported method and written expression with the unresolved status. Reverse lookup can support navigation. The ontology adds no inverse, transitivity or property-chain axioms. Display summaries preserve the underlying occurrences.
