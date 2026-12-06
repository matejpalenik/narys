# Relationship contract for the frontend–backend bridge

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 5 proposal for [ontology version `0.1.0-draft.2`](ontology.ttl). The contract covers [CQ-020 through CQ-022](development.md#competency-questions) and the [approved class snapshot](validation-reports/run-ou3hep/approved-ontology.txt).

## Participant links

| Property / IRI | Subject → value | Claim and source check | CQ |
|---|---|---|---|
| has assessed request<br>`urn:uuid:e81fc3e2-97e4-4a67-8a7d-11595532eb81` | Receiver assessment → Outbound HTTP request | Identifies the existing outbound HTTP request whose receiver the assessment considers. Use the same frontend occurrence in complete and withheld views. Cite the supported request construction and invocation. A destination pattern by itself supplies no assessed request. | CQ-020–CQ-022 |
| has selected browser path<br>`urn:uuid:a6936e99-608e-453b-9c12-382dc2ca423e` | Receiver assessment → Behavior path | Identifies the selected originating browser path from which the assessed request can be initiated. Trace the selected path and relevant guards to the frontend request, through supported continuations where needed. A segment that skips that request supplies no sending path. | CQ-020–CQ-022 |
| has receiving application<br>`urn:uuid:de0b2615-a17f-4a3b-8a24-f283ee6b0c10` | Receiver assessment → HTTP backend application | Identifies the backend application supported as applicable to the assessed request's destination context. Use evidence that relates the request's base or configured target to that application. The Narys page and app configuration support the root-relative case. A different app can register the same method and path. Keep a supported app identity when its operation is unresolved. | CQ-020, CQ-022 |
| has receiving operation<br>`urn:uuid:4ae4197e-1f57-47fd-a16b-2acdbd2edad5` | Receiver assessment → HTTP operation | Identifies an HTTP operation that the assessed request can reach in the supported receiving application context. Check that the application owns the operation's effective registration and the request method and path are compatible with it. Require evidence for all three roles below. Leave this link absent if the match is unresolved. A known operation can have an unresolved concrete handler. | CQ-020–CQ-022 |

## Evidence and outcome

| Property / IRI | Subject → value | Claim and source check | CQ |
|---|---|---|---|
| has request evidence<br>`urn:uuid:4abd94ae-f442-4e69-8cc6-6c0d14bc83d3` | Receiver assessment → Source span | Identifies a pinned source span that supports a request-side fact used by the assessment. Cite the guarded path, call, method, or target construction used in the assessment. Keep the written destination and call evidence when configuration is unavailable. | CQ-020–CQ-022 |
| has application context evidence<br>`urn:uuid:3fbbff96-00da-4a52-ba56-6e30add1d577` | Receiver assessment → Source span | Identifies a pinned source span that supports the applicability of a receiving application to the assessed request. Cite configuration, page or deployment-independent routing evidence that makes the receiving app applicable to this request. A repository ID or a shared path alone cannot establish that context. | CQ-020, CQ-022 |
| has receiving operation evidence<br>`urn:uuid:cf4823c5-d377-4ebe-8ba8-ee949d121733` | Receiver assessment → Source span | Identifies a pinned source span that supports the applicable receiving operation or its registration for the assessment. Cite the operation's method, mounted path or registration in the correct app. In the Narys case the route path and exported `POST` supply that evidence. An unrelated registration with the same spelling is outside this role. | CQ-020, CQ-022 |
| has receiver resolution<br>`urn:uuid:20277cd0-5c11-4be4-b6f9-09418c217327` | Receiver assessment → Literal | Records whether the selected assessment established an applicable receiving HTTP operation. Use the resolved meaning when the checked evidence supports the receiving operation. Use the unresolved meaning when the assessment cannot establish the receiver. An omitted assessment supplies no outcome. The frontend destination status stays independent. | CQ-020–CQ-022 |
| has unresolved receiver detail<br>`urn:uuid:63203fd8-c985-451e-9a19-bcce90ff7ec4` | Receiver assessment → Literal | Records the evidence gap that left the receiver unresolved in the selected assessment. Explain the missing configuration, missing applicable registration, or ambiguity in context. The detail describes the checked evidence. A guessed backend operation supplies no resolution. | CQ-021, CQ-022 |

Each evidence link references the shared **Source span**. Preserve its repository, immutable revision, file and line range. Check whether each span supports its assigned role in the selected scope. A span can serve more than one role when its contents support each one. The source pin limits the claim to the checked context. The application-specific evidence identifies which app's registration applies. [Pinned cases and standards](development.md#source-register)

## Admit and resolve an assessment

1. **Keep the known request and path.** Start from the selected behavior path and its source-supported request. A known invocation, written target and supported method remain visible when configuration or routing evidence is missing. Cite the facts available in the assessed scope.
2. **Check the application and registration.** Follow the request's supported address or pattern in its browser or configured context. Check method and mounted path compatibility against an operation exposed by a registration owned by the receiving application. Use the route semantics supported by the checked framework and configuration. Parameter names, similar path strings and equal revision IDs alone do not establish eligibility. The Narys root-relative pattern can support this source-level match while the deployed host remains unknown.
3. **Record the supported result.** Record an assessed receiver as resolved when the request, context, registration, and three evidence roles establish the operation. Record it as unresolved when the evidence leaves the receiver open. Preserve other supported facts, including the receiving app if established. A concrete entry handler uses the existing backend binding from the applicable operation or registration. An operation can be identified while its concrete handler remains open.

Identify an assessment by the known request, selected path and checked source and evidence scope. Include the applicable receiving context when supported. Deduplicate observations of the same assessed occurrence. Keep distinct assessments if withholding evidence or changing scope changes what was assessed. The frontend request can keep the same identity across those assessments.

## Lookup and canvas projection

| Case | Expected view and check |
|---|---|
| CQ-020 · Pinned Narys setup | Display **can reach** to the Narys `POST` operation when the checked matches and evidence roles support it. Return the same assessment on reverse lookup. Show the pinned request, app context, route and the backend's supported handler. |
| CQ-021 · Destination withheld | Preserve the same request and its method, call site, written target and available source. Show **Receiver unresolved** and the evidence gap. No resolved handoff is drawn. |
| CQ-022 · Same path in another application | Use the registration owned by the supported application. Withholding that registration leaves the known request and its path pattern visible. The same-path registration in the second application remains visible under its own identity without becoming the receiver. |
| Operation established, handler unresolved | Keep the supported handoff to the operation. Leave the concrete handler open and show whatever binding evidence the backend supports. |

The canvas label is a projection over a supported assessment and its participants. Grouped views retain the contributing assessment IDs and their pinned evidence. Forward and reverse lookup use that same occurrence. A source-supported handoff establishes possible dispatch in the selected context. Authorization, execution and response outcomes are separate facts.

The OWL domains and ranges assign participant types. The model declares no inverse, property chain, functionality, or global request-to-operation shortcut. Value sets, counts and graph integrity checks follow in Step 6. Step 7 verifies the exact answers on the pinned cases.
