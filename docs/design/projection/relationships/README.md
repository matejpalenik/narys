# Relationship projection

**Version:** 0.1.0-draft.1  
**Scope:** Projection step 5. Normative design rules for the next projection implementation; executable reference checks cover a deliberately restricted subset.  
**Dependencies:** SIR draft.3, mapping-registry draft.1 and navigation draft.1. Exact input digests are recorded in `edge-policy.json` and the mapping registry.  
**Non-goals:** A path-feasibility solver, whole-program call graph, runtime telemetry, final projection DTO, layout, React Flow implementation, or new ontology vocabulary.

## Objective

Produce understandable visual relationships without changing the meaning of admitted software knowledge. The canonical SIR remains authoritative. Projection relationships are read models with traceable support, not facts written back to the SIR. A visually connected pair of components is a claim: do not infer a call, execution ordering, data effect or actual runtime event from proximity, labels, semantic roles, containment or unrelated facts.

![Edge family and style reference](assets/edge-legend.svg)

## 1. Relationship taxonomy

Keep these dimensions independent.

| Dimension | Contract |
|---|---|
| Semantic family and predicate | Registered ontology predicate or explicitly registered qualified derivation; retain direction. |
| Derivation | Direct canonical relation; aggregated equivalent display relations; derived relation with a registered witness recipe. |
| Scope | Internal, incoming or outgoing relative to the selected canonical member set; boundary status is not a predicate. |
| Qualification | For example, a guard/case, binding level, selected path, potential effect, analysis context or pending completion. |
| Knowledge basis | Preserve the actual admitted assertion support bases and their context; a static source claim does not establish a runtime event. |
| Trace | Exact canonical participant IDs, relation IDs or derivation witnesses, and applicable assertion/evidence references. |

Canonical control-flow transitions form one family; normal, conditional, exceptional, cleanup and abrupt transfers are subtypes for presentation, not separate invented semantic predicates. Containment primarily uses nesting. Declaration, contract, schema, capability, invocation, implementation, dependency, communication and effect relations remain distinct. Preserve narrower specialist semantics when an edge is displayed under a broader visual family. For instance, a `TriggerInvokesStatement` association is a source-declared trigger relation, not evidence that a trigger fired.

The edge legend is a provisional design reference: line style, arrowheads, labels, port shapes and accessible text must preserve meaning in monochrome; colour is secondary. Do not overload dashed lines to mean both uncertainty and dependency without an explicit label. Use a written qualifier for possible/inferred/conditional relations, and keep source-evidence status in the inspector. Preserve canonical direction even when layout reverses its visual orientation.

## 2. Candidate selection and admission

1. Pin snapshot, projection policy, scope route, lens, perspective, detail, analysis context selection and budget. Use admitted canonical records only. Check authorization at the application boundary.
2. Select the execution membership before filtering the visible nodes. Do not follow calls to enlarge containment membership. Select exact source-supported static relationships incident to the represented structural or behavioural members according to the registry and lens.
3. For each candidate, identify the precise predicate, direction, canonical endpoints, status, qualifiers, context and supporting facts. An eligible `edge-candidate` in the mapping registry is not an emitted edge. Association endpoint types and specialist prerequisites still need checking.
4. Evaluate support within one compatible analysis-context selection. A fact is eligible only when its admitted supports are applicable to that selection, including any globally applicable contextless supports under the admission policy. Every premise in a derived relationship must hold under a compatible selection. Never join contradictory or mutually exclusive contextual findings into one relation. For multiple unresolved alternatives, show separate qualified alternatives or a disclosure; never silently pick one.
5. Project canonical endpoints to eligible visible placements or boundary aliases, then apply only registered aggregation/contraction rules. Preserve trace information and exact scope classification. Enforce scene budgets after reserving mandatory boundary, branch and uncertainty information. Return a deterministic, bounded output or a member-list fallback.

Do not infer missing support. Distinguish an explicitly unresolved finding from incomplete extraction, unsupported recipe, context exclusion, view filtering and budget omission. Use the existing `Coverage` and `AnalysisGap` records for analysis completeness; presentation omissions are projection metadata, not new analysis gaps. Do not draw an arrow to a guessed target merely because a written reference exists.

`edge-policy.json` indexes all 83 association kinds and all 21 record kinds with the `relationship` disposition from the approved mapping registry. Its `enabled-reference` status identifies only the executable checks in this package, not production release readiness. Other edge candidates and qualified findings require specialist recipes. Containment, contributors and inspector relationships retain their original disposition. The index is not another ontology and does not change any class or property UUID.

## 3. Exact endpoint projection and ports

![Collapsed skip branch retains its exact continue destination](assets/collapsed-branch.svg)

Let M be the selected canonical execution membership, including placed descendants and governing synthetic control points. For a canonical transition t = (s,d), its scope classification is:

- internal: s and d are both in M;
- incoming: s is outside M and d is in M;
- outgoing: s is in M and d is outside M.

Enumerate all incident transitions from the admitted graph. Do not manufacture an edge from lexical ordering, `BehaviorPath` segments or a `GuardCondition` alone. Control-flow endpoints are actual actions or control points; regions are represented through their members, not treated as canonical execution endpoints.

For every visible placement P, retain its canonical primary identity and exact represented-member mapping. An expanded placement's container boundary must not also claim all its visible children's primary endpoint assignments. The endpoint ownership function must be single-valued for the current rendering layer. Structural alternative parents can have separate validated routes; do not pick a primary owner arbitrarily.

For each original transition that crosses represented placements, map the exact endpoint to a port:

| Port information | Purpose |
|---|---|
| Projection placement ID | Identify the visible representation or alias. |
| Canonical endpoint ID | Preserve the actual action or control point. |
| Direction | Incoming or outgoing relative to the placement. |
| Canonical transition ID | Distinguish edges sharing an endpoint or pair of endpoints. |
| Qualifier reference | Resolve guard, case, completion token, boundary, owner and context from the transition. |

If no visible placement owns an endpoint, a boundary alias may refer to that known canonical endpoint. Its reason distinguishes outside-scope from known-but-not-represented-in-scope. An alias is a presentation identity, never a new software element. Do not create an alias for an unresolved target without a canonical target ID; use an inspector disclosure instead. A known target with no eligible visual component may be disclosed rather than fabricated into a different kind.

All original incident transitions must be accounted for as visual direct transitions, retained internal transitions in a collapsed placement, or disclosed omissions in a non-flow/list fallback. A visible self-loop remains visible if its canonical endpoint is visible; a transition wholly inside a collapsed region may be hidden but remains inspectable. Do not create a self-loop just because two different internal endpoints collapse to one card.

Production edge/port IDs are deterministic hashes of normalized, versioned scope, placement, canonical participant and relation identity (or registered rule plus ordered witness), and semantic qualifier. Do not use positions, labels or mutable array ordering. Canonical support IDs remain stable across re-projection; view IDs can change when endpoints are re-placed. The reference uses root-set scope IDs and explicit fixture placement keys, not the complete production navigation descriptor.

## 4. Control-flow abstraction and safety

### 4.1. Default: preserve edges, keep collapsed regions opaque

The MVP should not create transitive control-flow edges. Retain the actual transitions that cross region boundaries; render required synthetic test, dispatch, entry, join, exit or resume points when relevant. A collapsed region has a port inventory, not an unrestricted junction. Its inspector exposes hidden internal transitions and member/coverage information. Do not imply that every entry can reach every exit, even if a conventional graph renderer treats a node as connected.

There are two distinct presentation modes:

- An exact executable view exposes enough canonical endpoints and transitions to describe the known local CFG. Its arrows represent possible source-level transfers, not actual execution or proven feasible paths.
- An overview displays opaque expandable regions and their exact boundary ports. Internal traversal is explicitly not projected. Do not advertise such a view as a complete CFG or run path algorithms on its rendered node graph.

For the initial reference, no transparent point contraction, `BehaviorGroup` replacement in execution views, or invocation/await fusion is enabled. A lexical member view may still summarize established membership. If a valid execution projection cannot fit, use focused navigation or a member list. This deliberately tightens the approved navigation document's conditional folding rule: those optimizations remain possible, but are not yet enabled.

### 4.2. Future safe contraction gate

A derived flow edge must carry an **ordered canonical transition witness**. Before enabling a rule, establish all of the following: the intermediate nodes are eligible synthetic points (not executable actions, guards, calls, loop tests, branch alternatives, transfer targets, handler entry or cleanup resume points); the applicable predecessor and successor neighborhoods are known and complete for that rule; the exact candidate has one compatible incoming and one compatible outgoing normal transition at each removed point; the hidden point has no other relevant incident semantic relation; owner, context and qualifier state remain compatible; and no possible alternate entry/exit, exceptional transfer or cleanup state is lost. No inferred transitive reachability beyond the witness. Retain the omitted endpoint IDs and transitions and distinguish a path summary from a direct next-step transition. Prove these conditions with positive and adversarial fixtures before enabling the rule. A partial-coverage marker or absent transition is not evidence that an omitted alternative is impossible.

For a semantic summary of multiple executable members, additionally establish exact contiguous/non-overlapping membership and a verified boundary transfer relation with applicable conditions and completion state. The simpler default is to leave the region opaque, exposing its members on expansion. Never substitute a guessed entry-to-exit connection. If the member set overlaps other visible primary assignments, fail closed. No Boolean guard minimization or path-feasibility analysis is assumed in this phase.

### 4.3. Finally and abrupt completion

![Token-preserving cleanup lanes](assets/cleanup-ports.svg)

Keep the original `ControlFlowTransition.cleanup` payload: `boundaryId`, `completionKind`, `token`. A pending return, throw, break, continue or normal completion may enter cleanup and resume only in the matching context and completion state. Matching token labels are necessary but not sufficient to prove an internal path. A cleanup exception/abrupt completion may override the pending completion. Nested boundaries require ordered cleanup state (a stack or equivalent verified state machine) in any future reachability algorithm. Never union cleanup lanes because they share the same source occurrence or destination. Preserve separately recorded exceptions from a call and its await.

The bank-account reference contains four distinct completion tokens: `return-result`, `next-attempt`, `propagate-error`, `handler-exception`. `flow-49/50`, `flow-51/52`, `flow-53/54` and `flow-84/87` illustrate corresponding entry/resume pairs. Handler exceptions also enter via `flow-85` and `flow-86`. `flow-88` is a cleanup exception to the error exit, not a resume. The diagram is an authored explanation of these recorded lanes, not a path-feasibility proof or a claim that the fixture exhaustively models JavaScript exceptions. The repeated lanes denote shared source occurrences, not additional canonical nodes.

## 5. Non-control-flow relations

### 5.1. Core relation recipes

| Source of knowledge | Edge semantics | Required support / refusal |
|---|---|---|
| `DependsOn` | Dependency | Exact admitted association and endpoints. Do not call it invocation. |
| `ExposesOperation` | Capability | Association; use as capability membership only in the registered lens. |
| `ImplementedBy` | Implementation | Association; navigating follows the implementer, not lexical containment. |
| `CallSite.applicableBindingIds` -> `TargetBinding` | Invocation-reference candidate | Binding must refer to the call's `targetReferenceId`; bound `callableId` is the established target at its `bindingLevel`. `declared` is a declaration reference, not a concrete implementation. `implementation` supports a possible implementation target, not a guarantee of execution. |
| `WrittenModuleReference` -> `ModuleReferenceResolution` | Module reference | Established, applicable resolved chain with matching written reference and valid module endpoints. Retain the actual import/re-export and type-only/value distinction. Unresolved chain becomes a disclosure. Do not infer invocation. |

The reference enables only the first four rows in a contextless model; module-resolution derivation is specified but not implemented here. Require explicit support and preserve alternatives instead of selecting the first available binding. If a single written call has more than one implementation candidate, present the choices with their respective conditions/context. Never convert a declared-only binding to a concrete target. Keep a direct call site-to-target relationship even if an architecture projection summarizes it at component level; the source occurrence remains traceable.

### 5.2. Specialist relationship gate

![Evidence-backed effect and unresolved invocation](assets/effect-evidence.svg)

The specialist records and associations retain the mapping registry's existing semantics. Enable each recipe only after validating its endpoint rules, applicable context, cardinalities, source evidence and positive/negative fixture coverage. A generic `EffectClaim` remains blocked while its controlled effect vocabulary is not approved.

| Specialist rule family | Required witness before emitting an edge |
|---|---|
| HTTP receiver | `frontend_backend_bridge.ReceiverAssessment`: assessed outbound request, selected browser path, resolved receiving operation and compatible application context. Require the established positive resolution and relevant support; unresolved or competing assessment remains disclosed. |
| SQL effect | `sql_database.StatementEffect` or `SchemaChange`: registered action kind, exact definition-to-effect relation, written action target and established `TargetReference` resolution. Preserve guards, scope/transaction and target kind. A source-described schema change is not a deployed schema observation. |
| Backend SQL write | `backend_sql_bridge.WriteClaim`: selected `BehaviorPath`, `backend.DataAccessHandoff`, its applicable call binding, the matching SQL write effect and established target resolution, with path/effect/table-binding evidence. Label a possible write, not a verified runtime write or arbitrary transitive dependency. |
| Authentication / authorization | Relevant identity/gate findings, and for `auth_backend_bridge.AuthHandoffAssessment` the matching assessed operation, call site, selected backend path, positive resolution and selected identity binding or authorization gate. Retain authorization outcome and permission. Do not portray credentials as transferred or grant as exercised without runtime evidence. |
| Work / events | Source-backed configured trigger/handler/admission associations, selected operation and established binding where required. `WorkerBinding` involving an authored work item does not prove a running worker. Preserve configured/can/may semantics. |
| UI event / component | `frontend.EventHandlerBinding` requires event type, target element and bound callable; `nextjs_app_router.ComponentUse` requires an applicable established resolution chain and context before a render/reference edge. Written component use alone is not target resolution. |
| Schema and configuration | Use exact registered direct association semantics and target resolution; do not convert configuration selection or schema references into data reads or writes. |

For example, the original bank-account `save` invocation has a written reference and an inferred Persistence role, but no concrete target binding or established database write. The correct canvas displays the invocation and unresolved status, without an account table edge. The positive SQL example in the figure is hypothetical and shows the necessary witness categories; it is not a second assertion about the bank account fixture.

The `edge-policy.json` records every existing specialist candidate's status. All specialist derivations remain fail-closed in the executable reference, not silently emitted from arbitrary extension reference fields. A future implementation can activate them individually through registered and tested rules without revising the canonical ontology.

## 6. Aggregation and cross-scope relationships

![Aggregate only semantically compatible relationships](assets/relationship-aggregation.svg)

Non-flow aggregation is a rendering operation over eligible direct/derived relationship candidates, not transitive closure. First establish each candidate with exact canonical participants and support. Then map endpoints to placements. Group only by the same directed pair of placements, registered semantic family and predicate/derivation rule, compatible analysis context selection, binding level, modality, and identical applicable qualification (or a registered explicit alternative-set representation). Retain the underlying canonical source/target pair for each contribution, rather than computing a Cartesian product of the grouped sources and targets. Preserve assertion support independently; duplicate evidence for one fact is not a second invocation.

The aggregation's inspector must show each constituent relation and its qualifiers, actual participant IDs, evidence and selected context. Use the number of distinct contributing relations or call sites with an explicit unit, never an estimated execution count. Do not promote conditional knowledge to `always`, `must`, or actual execution. If conditions or contexts differ, keep separate edges or present an explicitly enumerated alternative set. The initial reference deduplicates binding candidates with the same target and level while retaining every binding ID; full cross-placement aggregation is a design contract, not implemented in the reference.

For an architecture overview, a collapsed component may show that contained call sites have supported potential invocations of another component. The component-to-component relationship must be labelled as aggregated potential invocations, with the original call sites and callable bindings available. If a reference is unresolved, count/disclose it separately, never create a guessed target. If a relation is entirely internal to one collapsed placement, retain it as hidden internal knowledge; do not fabricate an external edge. Crossing scope is orthogonal to derivation: a direct relation and an aggregate may each cross a boundary. Do not merge distinct boundary targets into an invented generic target. An explicit projection-only group may represent exact members, but cannot make claims about a target not present in the group.

Never aggregate control flow merely by endpoints, colour or family. Two true/false transitions to the same placement retain their distinct guard polarity; two cleanup resumes to the same destination retain their tokens. Keep exact port identity even if the layout visually bundles parallel edges. Do not infer arbitrary chains such as `A calls B` + `B depends on C` => `A writes C`.

## 7. Budgets, disclosures and inspection

The navigation defaults (24 primary nodes, 48 total nodes, 80 edges) remain provisional. Account for all aliases, junctions and mandatory edges. If an exact topology does not fit, use a smaller scope or an explicit member-list fallback. Never drop branch alternatives, exceptions or cleanup transitions and continue labelling the scene a complete flow view. A list fallback retains the known counts, reason and a route to narrower detail; production may store a bounded manifest/reference rather than ship all omitted IDs. An `unsupported` specialist rule is not an unresolved canonical reference or an absent relationship.

Every edge inspector must eventually resolve: predicate/derivation rule and version; canonical endpoint identities and current placements; original transition or association IDs and/or ordered witness; qualifiers, status, context and applicable assertion supports; evidence source origin/revision/span; and disclosure about omitted/internal relations and extraction coverage. Association provenance may be addressed by its canonical subject/predicate/object assertion key; do not invent missing assertion IDs. Resolve evidence and membership lazily through repository ports. The final inspector DTO will be established in the next projection phases.

## 8. Reference implementation and verification

`reference.ts` and `verify-relationships.ts` are deliberately read-only reference code for the pinned, contextless bank-account SIR. They preserve exact crossing transitions, allocate per-transition endpoint ports, partition hidden internal transitions, preserve qualifier payloads, and fall back rather than truncate when budgets fail. They exercise core binary candidates and call binding candidate deduplication (positive bindings are synthetic test cases, not source evidence). They are not a complete projection engine, admission validator, full contextual policy, reachability analysis, layout algorithm or renderer. They read the full fixture; do not use that approach for production million-record snapshots. Production needs indexed bounded queries, verified source status and authorization, exact context-aware support selection, complete navigation IDs and bounded disclosure manifests.

Run from the root of the repository, with the SIR, mapping and navigation packages installed:

```sh
node --experimental-strip-types docs/design/projection/relationships/verify-relationships.ts .
```

The supplied local run used Node 22.16.0 and TypeScript 5.8.3, strict checking, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, and `noImplicitOverride`. See `test-results.txt`, `validation-results.json` and `diagram-index.json`. SVGs are editable design specimens. Their fixture references are checked against the exact SIR, not production-generated projections. Reuse the existing SVG icon library; no new projection kind, SIR record, ontology class or association is introduced. No existing application or specification files are overwritten.

## 9. Next deliverable

The typed projection output schema should unify the approved mapping, navigation and relationship policies into one deterministic read contract: scene identity, nodes/placements, exact ports, edge derivation/support, scope routes, coverage and budget disclosures, and a distinct layout contract. Then define the inspector and evidence DTO, generate executable golden projections, and establish Storybook acceptance tests. Do not implement the extraction redesign or revise canonical persistence in this step.
