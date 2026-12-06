# Relationship contract for the standalone HTTP route-based backend module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 5 relationships approved. The [OWL ontology](ontology.ttl) owns property definitions and type implications. This contract specifies when a source-backed finding supports a relation and how Narys can present it. See the [approved class boundaries](taxonomy.md), [competency questions](development.md#competency-questions), and [Step 6 draft validation rules](constraints.md).

**Ontology version** — `0.1.0-draft.2`, version IRI `urn:uuid:bff25178-6e00-4c49-a245-523dd5ba2ec5`.

## Worked example

A registration binds `POST /files` under `/api` and exposes `POST /api/files`. Its resolved handler supports two selected paths. The predicate `filename is missing` is true on the path that reaches a declared `400`. Its false branch leads to a path that can call `service.create(file)`, then `repo.save(file)`. When the latter binding supports an implementation that persists the file data, record a data-access handoff at that call. A direct handler uses the same behavior relationships with fewer call sites.

| Change to the example | Supported result |
|---|---|
| Remove the mount evidence | Preserve the route declaration, local `/files` fragment, written handler designation, and any independently supported local binding. Leave the final path and exposed mounted operation unresolved. |
| Remove the implementation binding of `repo.save` | Preserve the leading call site, target text, and reachable prefix of the path. Keep a declared interface binding if supported. Leave the implementation binding and handoff absent. |
| Resolve `repo.save` to a logging-only implementation | Show the concrete call binding and its supported path. Report an empty set of supported data-access handoffs for the reviewed logging path. |
| Supply only a contract that lists `400` | Show the declared operation response. A connection from the missing-filename path needs the guard and exit evidence. |

## Assertion and presentation rules

- **Context and identity.** Read every relation in its declared direction. Resolve the application, registration, method, and checked revision before showing an HTTP dispatch. Within that revision, use declaration and registration occurrences to distinguish mounts. A single declaration mounted under two prefixes has two registration contexts. Within a selected behavior path, identify each segment by its entry context and place in the supported trace. One source call site can participate in more than one selected path. Deduplicate only when source occurrence, participants, and applicable qualifications match.
- **Selected behavior paths.** Use linked instances of the approved **Behavior path** class as segments of the selected trace. A segment can carry a branch condition, leading relevant call, or outcome as supported. Link the immediate continuation with its own identity when intermediate steps matter to the answer. Follow the links in order and retain upstream guards. Represent alternative selected branches as distinct paths. An unresolved binding can end the supported prefix. The sequence describes code-supported reachability under stated conditions.
- **Bindings and handoffs.** Give a binding its own identity from the written reference, callable, applicable scope, revision, and resolution level. Check the relationship between the designation and target at the selected site before asserting a binding. When the evidence only resolves a declaration or interface, record that level and leave the concrete implementation unresolved. A handoff needs a concrete binding at the same leading call site and evidence that the implementation is responsible for data access along that path. Its identity uses the path segment and that binding. Keep a handoff local to the earliest supported qualifying call on the selected path, and retain any preceding material gap.
- **Evidence and gaps.** Keep repository, immutable revision, file and line span for each decisive fact. Record which roles the spans support, such as route declaration, mount, invocation, guard, or target resolution, in the evidence record for the claim. Cite both sides of a binding and the branch that makes it applicable when they differ. Only assert the supported portion when evidence is missing, ambiguous, or contradictory. Attach a path-specific gap to its selected segment when another segment can resolve the same reference. A missing edge conveys no negation. A logging-only target and an unknown target retain different evidence and outcomes.
- **OWL and validation.** Domains and ranges express type implications. A slash in the catalog lists alternative source types and the OWL domain uses a union. The evidence property has a source span range and leaves its domain open. Datatypes, required fields and counts, resolution levels, and integrity checks across the path and binding participants belong to Step 6.
- **Canvas.** A compact “Dispatches to” edge can be projected from the registration, reference and relevant implementation binding. A “Calls” edge can be projected from a call site and the binding that applies on the selected path. Preserve the occurrence, branch context, and pinned evidence behind each edge. Show “Data access” only for a supported handoff. Use reverse lookup for incoming navigation. These shortcuts are consumer projections with source checks. The ontology declares no inverse, transitivity, symmetry, functionality, or property chains.

## Object property catalog

### HTTP routing and the interface

| Property / IRI | Source → target | Evidence, example, or boundary | CQ |
|---|---|---|---|
| has route registration<br>`urn:uuid:5ac0e39b-25a8-4e17-9ced-e958503d934b` | HTTP backend application → Route registration | The app registers the files blueprint. Follow app setup to the registration. Importing the blueprint alone leaves this link unsupported. | CQ-013, CQ-016 |
| registers route<br>`urn:uuid:4711fc2f-22c6-42d1-8196-132add20f47c` | Route registration → Route declaration | The `/api` registration binds the files declaration. Check how the framework attaches the selected declaration. A second mount uses a separate registration. | CQ-013, CQ-016 |
| has mount context<br>`urn:uuid:d74c7bf1-7a89-47cb-b49f-e9189d8c9e43` | Route registration → Mount context | Follow the mounting chain and prefix values. Where intermediate mounts are unknown, retain known parts and leave the effective prefix and mounted path unresolved. | CQ-013, CQ-016 |
| exposes HTTP operation<br>`urn:uuid:e0ae5a23-c89b-4418-9838-519254c81dd3` | Route registration → HTTP operation | Support the method and final path matcher through actual registration and mount rules. The handler implementation can remain unresolved even when the exposed operation is known. | CQ-013, CQ-016 |
| has HTTP handler reference<br>`urn:uuid:ae66fc78-46cc-49c1-8b87-ddc11b474228` | Route declaration / Route registration / HTTP operation → HTTP handler reference | Keep `createFile` or the inline handler expression with its source. Use the context established by the source. Keep a method-specific override separate from a shared registration. | CQ-013, CQ-016 |
| has HTTP handler binding<br>`urn:uuid:bf861a2f-a2b0-4da6-8126-5fb634acb3ce` | Route declaration / Route registration / HTTP operation → Target binding | Use registration and callable evidence to connect the designation to the supported callable. A known declaration-level binding can survive a missing mount. Check method and scope before reusing a shared binding. | CQ-013, CQ-016 |
| has HTTP request input<br>`urn:uuid:5bd06805-e687-4790-b12f-f48a73a2c684` | HTTP operation → HTTP request input | The create operation accepts `filename` in the request body. Support it with declaration or extraction code. An unrelated local variable with the same name is a boundary case. | CQ-014 |
| declares HTTP response<br>`urn:uuid:35502657-259e-4782-b7f4-c4b6aec8ee16` | HTTP operation → Declared HTTP response | An OpenAPI entry can support a `400` response for the matched operation. Establish source-path reachability separately. Keep distinct outcome sites when their conditions or evidence differ. | CQ-014 |
| has behavior path<br>`urn:uuid:14364027-8b49-4b21-b860-33d9c3d288c0` | HTTP operation → Behavior path | Tie method and registration to the applicable handler and selected path. Scope attaches at this boundary. A route listing alone supplies no handler behavior. | CQ-014, CQ-015, CQ-016 |

### Reusable behavior

| Property / IRI | Source → target | Evidence, example, or boundary | CQ |
|---|---|---|---|
| is in callable<br>`urn:uuid:8b058da5-37fe-4de2-83dd-e72fddb888e9` | Behavior path → Callable | The reject segment belongs to the handler. A subsequent segment can belong to a called service. Use enclosing source and applicable bindings to support the transition. | CQ-014, CQ-015, CQ-016 |
| checks operation input<br>`urn:uuid:c20c68d9-77ac-4ea8-8b9a-25156318889a` | Guard condition → Operation input | Show that the check uses request-derived `filename`. Keep the input binding if a renamed local is checked. A similar name or an unused declaration supplies no link. | CQ-014 |
| requires guard true<br>`urn:uuid:70741495-5273-4c31-ac71-0e33fb7ac328` | Behavior path → Guard condition | The predicate `filename is missing` is true on the rejection branch. Cite the predicate and its outgoing branch. | CQ-014, CQ-015 |
| requires guard false<br>`urn:uuid:6ac6bfb6-e3a3-4eb6-a642-2d392f2fcb24` | Behavior path → Guard condition | The same predicate is false on the path that can reach creation. Preserve the written predicate when assigning branch polarity. | CQ-014, CQ-015 |
| has leading call site<br>`urn:uuid:803dc456-d270-4268-8e20-a93edbbe893f` | Behavior path → Call site | The first segment reaches `service.create(file)`. A later segment reaches `repo.save(file)`. A rejection segment can end without a call. | CQ-015, CQ-016 |
| continues with behavior path<br>`urn:uuid:507db9ce-360b-43ef-bdb4-b52627da2bd5` | Behavior path → Behavior path | Read the continuation chain in order. Cite local control flow or the applicable call and binding context. Reachability of both sites somewhere in source supplies no order. | CQ-014, CQ-015, CQ-016 |
| has call site caller<br>`urn:uuid:0ef5db93-f227-4a16-9ee0-595cbd82af9c` | Call site → Callable | `repo.save(...)` occurs in the service body. The route handler is upstream and has its own call site when it invokes the service. | CQ-015 |
| has call target reference<br>`urn:uuid:b832e734-4e17-478a-ade1-940b3b0fa226` | Call site → Written call target reference | Preserve `repo.save` at this invocation, including the receiver context in the source evidence, when its implementation is unknown. | CQ-015, CQ-016 |
| has selected call binding<br>`urn:uuid:d567e551-8b0e-4cd6-8351-683d6eddbc5a` | Behavior path → Target binding | Use source to justify the reference, callable and applicability. An interface binding may be retained while the effective implementation remains unresolved. | CQ-015, CQ-016 |
| binding has reference<br>`urn:uuid:bd588432-ebdb-4aa7-9093-0991b9f7e080` | Target binding → Written callable reference | Follow the particular route-handler or call-site occurrence. The same text at another site can have a different binding. | CQ-013, CQ-015, CQ-016 |
| binding has callable<br>`urn:uuid:8381b6fe-d7c4-4021-967d-5c5536201000` | Target binding → Callable | A concrete implementation and an identifiable interface method can each be supported at their own level. Preserve the level and the evidence for the specific target. | CQ-013, CQ-015, CQ-016 |
| reaches declared outcome<br>`urn:uuid:81688821-4dc7-48f4-9d5c-34706fb22263` | Behavior path → Declared outcome | Follow the rejection branch to the `400` return. A contract listing `400` alone supplies no link from a particular path. | CQ-014 |
| has data-access handoff<br>`urn:uuid:fa0b7329-8da3-4e12-9a40-0988597689cf` | Behavior path → Data-access handoff | Follow source from the applicable guard through the call to concrete data-access responsibility. A resolved logging target or unbound `save` reference supplies no handoff. | CQ-015, CQ-016 |
| handoff uses binding<br>`urn:uuid:96ecfd61-d82c-4cd7-b084-23df0c9e50b8` | Data-access handoff → Target binding | Use the binding for that segment and call site. A name, interface declaration alone, or concrete logging implementation supplies insufficient support for this effect. | CQ-015, CQ-016 |

### Source evidence

| Property / IRI | Source → target | Evidence, example, or boundary | CQ |
|---|---|---|---|
| has source evidence<br>`urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4` | Supported element or occurrence → Source span | Cite each decisive registration, guard, invocation or binding span as applicable. A span can establish one part of a claim while other required evidence is still missing. | CQ-013–CQ-016 |
| is at source revision<br>`urn:uuid:d0027d36-d5e3-4158-a7a7-57a3d9971628` | Source span → Source revision | A source path and line range refer to the checked revision. A path at another revision requires separate evidence. | CQ-013–CQ-016 |

## Literal-valued property catalog

| Property / IRI | Source | Example or boundary |
|---|---|---|
| declares HTTP method<br>`urn:uuid:1daa3a79-0120-4104-bd49-6846ca91b0dc` | Route declaration | A local declaration can list `GET` and `POST` before mount resolution. |
| has HTTP method<br>`urn:uuid:8798e322-3665-4e9a-bd44-78791a12a622` | HTTP operation | The registration exposes `POST`; an implicit method needs verified framework semantics. |
| has route fragment<br>`urn:uuid:198676f7-bab3-499d-9b1b-a03097d3cb5e` | Route declaration | Keep `/files` available with an unknown mount. |
| has mount prefix<br>`urn:uuid:d711b374-9d58-4b3e-9135-069736606e15` | Mount context | Use `/api` when the mounting chain supports it. An explicit no-prefix case is distinct from an unknown prefix. |
| has mounted path template<br>`urn:uuid:9e4263cb-1986-4779-aec7-2766dddd7926` | HTTP operation | `/api/files` follows from the local route and its mount. |
| has input name<br>`urn:uuid:f5d6b840-62ec-44a3-8c3c-41659d9f7714` | Operation input | `filename` is the input name even if the handler stores it under another local name. |
| has HTTP input location<br>`urn:uuid:d992bea6-1c0c-454b-b65d-31b670e6da51` | HTTP request input | For example, the request body or a route parameter. |
| has HTTP status code<br>`urn:uuid:74383712-757b-449d-bf69-2233615c48e0` | Declared HTTP response | The selected rejection path returns `400`. |
| has guard expression<br>`urn:uuid:fa0c9060-da75-4628-8100-7df596839de4` | Guard condition | Keep its polarity as written and record selected branch truth separately. |
| has callable name<br>`urn:uuid:6c334868-bb1e-4d44-ade9-e9bf3cc5a6f7` | Callable | An inline callback can still be identified by its source occurrence. |
| has written reference text<br>`urn:uuid:7d4680cb-9138-4e29-bd37-2a2870846e7a` | Written callable reference | Keep `repo.save` even without a binding. |
| has binding level<br>`urn:uuid:09949274-86bf-42c5-bff3-33259bf7a1d4` | Target binding | For example, declared target or concrete implementation. The allowed values and completeness rules belong to Step 6. |
| has unresolved detail<br>`urn:uuid:c525bdbe-5235-4bba-a171-c54bfac3cd30` | Route declaration / Route registration / HTTP operation / Mount context / Behavior path / Written callable reference | Record a missing mount in its route context. When the interface is known and only one path lacks the implementation binding, record the gap on that path segment. |
| has repository identifier<br>`urn:uuid:b168aea5-1e31-4b8a-8542-50f23c517198` | Source revision | Use a repository identity independent of its current checkout location. |
| has revision identifier<br>`urn:uuid:608fcc54-6f93-42c2-909b-8b9d0eb567ff` | Source revision | Use the checked commit identifier. |
| has source path<br>`urn:uuid:32ea5358-8a10-4f3f-8d1e-ad8eac16e832` | Source span | `src/server/routes/files.ts` in the selected revision. |
| has start line<br>`urn:uuid:20833dcf-0448-40d7-9148-6504c0a3132a` | Source span | The first line of the registration call. |
| has end line<br>`urn:uuid:386b7792-45c7-441c-8887-cf9471d53909` | Source span | The last line of the registration call. |

## Verification scenarios

| Question | Positive case | Counterexample and incomplete case | Check at the instance checkpoint |
|---|---|---|---|
| CQ-013 | Read the matching method, mounted path, app, handler, and decisive spans. | Another method is a separate operation. A local route with missing mount evidence leaves the mounted operation unresolved. | Compare the exact operation and handler set against the application registration and checked mount context. |
| CQ-014 | Trace missing `filename` to the `400` outcome and the other branch toward creation. | A response declared only in an API contract has no supported branch link. The rejection path contains no call to creation in the example. | Inspect input binding, guard truth and path order from the original source. Compare the exact reachable outcomes and calls. |
| CQ-015 | Follow direct and layered paths to the supported call site and implementation binding. | A resolved logging-only call and an unbound target both leave the handoff absent. The upstream supported path and call site remain visible. | Compare ordered occurrence and target identities, applicable guards, and the handoff against the source-backed expected sets. |
| CQ-016 | Keep a known local route fragment or a written reference and its evidence. | Use a missing mount or missing concrete callee case. Preserve any independently resolved declaration or interface and omit unsupported resolved links. | Withhold decisive source in a positive fixture and compare the retained facts and absent unsupported claims. |
