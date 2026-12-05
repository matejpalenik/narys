# Projection principles

This is a proposed ontology-to-canvas **classification contract**, not an implementation, visual styling specification, layout or serialization schema. The ontology expresses knowledge; a deterministic projection selects and presents it.

## Five representation kinds

| Kind | Meaning | Example |
|---|---|---|
| Component | A visible subject with a standardized structural or behavioral type. | Application, module, callable, invocation, table. |
| Container | A component whose children may be expanded in the current view. | Software system, class, callable body, loop, exception boundary. |
| Edge | A source-backed typed relationship or qualified claim projected between represented subjects. | Dependency, call, control flow, read/write. |
| Annotation | A semantic role, guard, uncertainty or contract detail attached to a component/edge. | Retry, `command.dryRun`, unresolved target. |
| Inspector-only knowledge | Supporting detail not normally rendered as a node. | Source span, reference, binding, principal context, claim provenance. |

A semantic role or evidence record does not become an independent node simply because it is an OWL class or an individual. A selected trace may be overlaid for navigation. A behavior group may be a temporary summary container, but it does not change canonical containment. Projection classification belongs to this separate design contract, not the ontology glossary.

## View invariants

1. Use a single canonical identity for a subject across views. A visual occurrence is not a new semantic identity. If the same subject appears in multiple contexts, preserve its context and link back to its identity.
2. Choose a renderer from the structural or behavioral type. Attach a meaningful name, semantic role and optional technology specialization. Extensions can supply specialized renderers without inventing generic types. Multiple roles must not multiply a component.
3. Show structural composition in an architecture view; local control flow in a callable behavior view; relevant data/effect edges in a targeted effect view. Do not show all relationship families by default.
4. A collapsed region summarizes its existing members. A projected edge retains the supporting canonical relation/claim IDs and the real endpoints. Aggregate edges must not imply a new direct call, unconditional flow or verified write.
5. Branches show conditions and polarity. Loops show repetition. `break` and `continue` go to the appropriate target; cleanup transitions preserve pending completion. Do not collapse distinctions that change these semantics.
6. Do not label syntactic possibility as guaranteed runtime reachability. Retain analysis gaps and the basis of inferred labels. An inferred persistence role does not create a database edge.
7. Default-hide evidence and synthetic control points only when doing so preserves distinctions. Open the inspector to review provenance, binding level, exact source and uncertainty. The canvas must be able to drill down without altering the underlying graph.

## Example

`await this.repository.save(account)` has one call-site identity, nested in an await occurrence in the false dry-run branch. It can be projected as a single **Persist bank account** node (`Call site`, inferred `Persistence` role), with its await qualifier, enclosing execution conditions, written reference and line 73 visible in the inspector. No concrete target, database write, table or transaction is established by the snippet. The await can be expanded where suspension and completion are relevant.

The `Load bank account` summary groups the account lookup assignment and the existence check. Opening the summary exposes the underlying call, await, assignment, decision and throw; grouping introduces no new executable call or control-flow edge.

## Extension contract

When proposing a new class/property in any module, document its canonical identity, whether it is a component or supporting fact, which core concept it specializes or links to, and its default projection kind. This is a governance rule. Do not put pixel geometry, colors, zoom levels, or layout decisions in OWL.

## Initial per-concept presentation mapping (non-normative)

| Concept | Proposed representation |
|---|---|
| Software structural element | Abstract |
| Software system | Architecture container |
| Software application | Architecture container |
| Software component | Composition container |
| Software resource | Architecture/component node |
| Data resource | Architecture/component node |
| Source module | Composition container |
| Type declaration | Composition node |
| Class declaration | Composition container |
| Interface declaration | Composition node |
| Callable | Expandable operation node |
| Operation | Operation node; fold into callable when appropriate |
| Operation input | Inspector/contract port |
| Declared outcome | Inspector/contract port |
| Data field | Inspector |
| Behavior element | Abstract |
| Behavior region | Expandable behavior container |
| Sequence | Expandable behavior container |
| Loop | Loop container |
| Collection iteration | Iteration container |
| Decision | Decision component |
| Multi-way selection | Multi-way decision component |
| Branch region | Branch container/edge label |
| Exception boundary | Expandable exception container |
| Catch clause | Exception branch |
| Finally clause | Cleanup branch |
| Control-flow endpoint | Abstract |
| Action | Behavior node |
| Call site | Invocation node |
| Assignment | Behavior node |
| Evaluation | Behavior node or folded detail |
| Return | Return node |
| Throw | Throw node |
| Break | Control transfer node |
| Continue | Control transfer node |
| Await | Behavior node or folded detail |
| Control point | Edge junction; hidden where safe |
| Control-flow transition | Control-flow edge |
| Guard condition | Edge label/inspector |
| Behavior path | Trace overlay, not a canonical component |
| Semantic role | Badge/label |
| Semantic role claim | Badge/inspector |
| Effect claim | Effect edge/inspector |
| Behavior group | Optional summary container |
| Written callable reference | Inspector |
| Written call target reference | Inspector |
| Target binding | Resolved call edge/inspector |
| Source revision | Inspector |
| Source span | Inspector |
| Analysis gap | Unresolved annotation |
| Written module reference | Inspector |
| Module reference resolution | Dependency edge/inspector |
