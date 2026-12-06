# Recursive drill-down and abstraction

**Version:** 0.1.0-draft.1  
**Scope:** Projection step 4. Normative navigation policy for implementation; diagrams are design specimens.  
**Dependencies:** SIR draft.3, mapping-registry draft.1, approved projection principles.  
**Out of scope:** derived edge algorithms, final projection DTO, layout, React Flow implementation, cross-revision continuity and live execution.

## Objective

Allow engineers to explore software recursively, from an architecture boundary to an individual source occurrence, without changing its canonical identity or losing relevant execution semantics. A projection scope selects a bounded subset of admitted software knowledge; it is not itself a software element. Drill-down must work from any supported element, not only from a fixed system/container/component hierarchy.

![Navigation routes: distinct capabilities, composition and implementation](assets/navigation-routes.svg)

## 1. Scope and placement

A scope is a query over one pinned snapshot. Its immutable logical descriptor consists of the snapshot ID, canonical anchor (or explicit workspace index), perspective, membership lens, applicable analysis-context selection, projection-policy version and canonical placement route. The route contains typed, validated membership or reference steps. A route is navigation provenance, not another canonical containment graph. Use direct anchors instead of inventing missing ancestor boundaries. The workspace index is projection-only, backed by an explicit selected repository/inventory and coverage. It may show several roots and must not imply that these form an established system.

Use the following lenses. These are selection rules, not new ontology classes.

| Lens | Anchor and members | Canonical basis | Navigation meaning |
|---|---|---|---|
| Structure | Structural element; direct registered containment children | `StructuralPart`, `Declares` or applicable specialist containment associations | Explore composition or declarations |
| Capabilities | Component or application; exposed operations | `ExposesOperation` and registered specialist exposure facts | Explore available capabilities; not lexical containment |
| Implementations | Operation; established implementing callables | `ImplementedBy` or an applicable, established specialist mapping | Follow implementation, not containment |
| Body | Callable; its established root executable region | Root placement and owner | Enter executable implementation |
| Behaviour | Placed behavior; direct nested occurrences | `placement.kind=child`, matching `parentId` | Explore lexical composition |
| Summary | Selected `BehaviorGroup`; its established members | `regionId`, `memberIds`, `basis` | Explore a semantic abstraction |
| Referenced target | Any eligible record with established target | Registered dependency, binding or other qualified relationship | Navigate to target in its own scope |

Do not infer containment from `ownerId` alone, source overlap, `callerId`, a resolved call, a similar name, a path trace, or an adjacent canvas node. Unplaced occurrences may be disclosed in the owner's inspector as unplaced findings when ownership is established, but not inserted into a guessed body. An absent root does not mean an empty body.

Structural and declaration membership can overlap. Select a lens and preserve all applicable supporting association IDs for a member in that placement. Never impose a globally unique structural parent; use distinct placements when the same element participates in two different valid routes. Reject cyclic containment traversal, even if a corrupt input graph evades admission. Reference traversal can revisit a subject; do not recursively expand reference targets.

### Identity

- Canonical identity is the SIR record ID. It is the selection, evidence and inspector anchor.
- Scope identity is a deterministic hash of the normalized, versioned scope descriptor. Canonical serialization must include explicit lens/context choices. Reject incompatible snapshot, policy, context or route rather than silently reinterpret it.
- Visual placement identity is a deterministic function of scope identity, primary canonical ID and an explicit placement discriminator (ordinary member, boundary alias or qualified occurrence where needed). Ordinary members in a scope have one placement per record. Membership support, page offset, array order, labels, position and expand/collapse state do not participate in placement identity. A different scope may give the same record another visual placement; it is still the same software subject.
- A summary with an existing group uses that group's ID. Projection-only summaries, continuation markers and aliases have explicitly noncanonical IDs and an exact member or target mapping. They do not enter the SIR.
- Cross-snapshot navigation is a separate operation. Never assume IDs or placements survive a Git revision change; continuity belongs to the revision-comparison design.

## 2. Interaction contract

| Action | Required behaviour |
|---|---|
| Select | Inspect current primary record without changing focus. |
| Expand inline | Reveal the next direct level in the same scene; keep the outer component identity and boundary. Do not fetch or expand all descendants. |
| Collapse | Hide descendants of this placement only; preserve represented membership and applicable crossing relations. If a valid collapsed flow is not available, show a boundary disclosure instead of fabricating a continuation. |
| Open focus | Enter the selected element's eligible scope as a new scene, with a breadcrumb and a return frame. |
| Follow reference | Open established target separately, or present a choice of applicable targets. Never use a call target as a nested child. An unresolved reference opens the inspector. |
| Back | Restore previous scope, page, expanded placements, selection, viewport and layout state for the pinned snapshot. |
| Change detail | Re-evaluate the registered selection policy. Retain the focused canonical identity and disclose removed details. |
| Change perspective | Re-project the same anchor where supported; otherwise show a supported alternative explicitly. Do not silently substitute another subject. |

The component registry controls available actions. A record may support both `Open body` and `Follow target`; use distinct affordances and accessible labels. An operation with several implementers offers a choice. A callable with no modelled body exposes coverage and evidence, not an empty success state. A terminal action may still have nested expression evaluation and be expandable.

Keep one focused scene. Default to compact, direct-member presentation. Inline expansion is a bounded convenience; if the full next level and required boundary information do not fit, offer focused navigation. The same canonical scope data serves inline and focused presentation. Layout and viewport are session state, not part of the SIR, or of canonical identity. Do not trigger an extraction job merely because the user pans or zooms. Semantic zoom may change labels and density; navigating to another scope is an explicit action.

Navigation history stores request, snapshot, focus route, page/cursor, selected canonical and placement IDs, expanded placement keys, viewport and applicable layout state. Re-open from the same immutable snapshot and policy. If the snapshot has expired or a policy is incompatible, disclose this and offer an explicit return to an available scope. Do not auto-rebase history to the latest commit.

## 3. Abstraction and progressive disclosure

![Direct executable membership, then deeper scope](assets/behavior-drilldown.svg)

Membership and execution remain different. Source order provides a stable lexical ordering, never a proof of execution order. Behavioural children are ordered by `placement.sourceOrder`, then canonical ID as a deterministic defensive tie-breaker. Structural children use canonical ID ordering in the reference policy; more readable registered sort policies may be introduced separately, with explicit versioning and stable tie-breaks. Never paginate by mutable label or input order alone.

| Detail profile | Default selection policy |
|---|---|
| Overview | Direct registered components; compact nested regions; selected, verified summaries only when safe. |
| Detailed | Direct lexical regions/actions, relevant guard or synthetic endpoints and explicit control transfers. |
| Implementation | Direct source-backed occurrences and nested expression evaluations; source evidence on demand. |

Detail profiles are not separate canonical graphs. The mapping registry determines whether a record is eligible in the chosen perspective. Missing support stays missing. On an architecture-to-behaviour navigation, explicitly switch to the behaviour perspective when opening the callable body. On a structural focus with hidden declaration members, expose the implementation perspective as an available action.

### Initial conservative folding policy

1. Keep lexical regions by default, including root `Sequence`, loop bodies and catch/finally regions. Opening a callable may enter its established body in one UI action, provided the actual body ID and route are retained. The reference tests expose the root separately.
2. Do not hide guards, switch alternatives, loop-test/exit endpoints, short-circuit evaluation, exception/cleanup paths or transfer destinations if this changes the meaning. The relationship stage will formalize which transparent-region contractions are safe.
3. An admitted `BehaviorGroup` is eligible only when its scope, member set, claim basis and context are established. Initial compact replacement is restricted to unique, non-overlapping, contiguous direct siblings within one owner and region, with no overlapping selected summaries. This is a conservative presentation restriction, not an ontology invariant. More complex groups can still be inspected as a member list. Contiguity alone does not establish a safe control-flow abstraction; the next phase must validate its boundary transfer semantics. Until then, render members rather than invent a flow edge.
4. Fusing an `Await` and nested invocation is allowed only after proof that entry, suspension/completion, exceptions, represented IDs and applicable edges are preserved. Do not infer this from adjacency. Keep the two actions independently navigable when not proven equivalent.
5. Never group independent operations merely because they share a semantic role or name. Do not dynamically ask the extraction agent to choose visual groupings. Registered projection-only grouping must preserve exact membership and uncertainty, and must be marked as an abstraction.
6. A scope may reveal source order or group membership without displaying control-flow edges. Do not add sequential arrows just to connect the visible nodes.

## 4. Boundary preservation

![Skip branch cut and finally completion tokens](assets/scope-boundaries.svg)

Before any collapse or budget filtering, enumerate the actual direct/represented members and their canonical descendants. Include control points governed by those regions. This set is the scope's execution membership, not necessarily its visible node set. Do not traverse invocation targets or dependency edges to expand membership.

For each selected executable member set M, derive a raw control-flow cut from admitted transitions: incoming has source outside M and target inside M; outgoing has source inside M and target outside M; internal has both inside. Keep original transition IDs, source, target, owner, transition kind, guard/case fields, cleanup completion kind/token/boundary, context and evidence. Do not infer reachability from the mere existence of paths or join incompatible completion lanes. A synthetic point may remain visible when collapsing it would lose distinctions. A boundary alias names an established canonical external endpoint, not an invented external component.

For the fixture, `skipContinue → iterationTest` (`flow-20`) crosses the `skipBranch` boundary. The `finally` region has entry and resume transitions for `return-result`, `next-attempt`, `propagate-error` and `handler-exception`. Preserve the distinct pending-completion tokens. Cleanup can itself fail; these token-resume alternatives are not a complete runtime trace or a guarantee of normal cleanup.

The cut is **not** a visual edge set. It does not prove that a particular entry can reach every exit. Do not replace a region by an unrestricted all-to-all junction. The next step will specify safe edge derivation, aggregation, ports and typed unresolved disclosures. Effects, calls, dependency relations and context-qualified findings have separate relationship rules; the reference cut test implements control flow only.

## 5. Bounded complexity

![Membership pagination of the protected region](assets/bounded-scope.svg)

Provisional starting profile for the MVP (tunable by UX evaluation): 24 primary/member nodes per scene, 48 total visual nodes including boundary aliases and synthetic points, 80 edges. Count expanded descendants against the same scene budget. These are UX defaults, not completeness claims or SIR constraints. The reference verifier uses a smaller page size for testing and an arbitrary safety ceiling of 100 member entries.

1. Query only the selected focus's indexed direct members, applicable context and supported projection kind. Retrieve only the relevant edge neighborhood and supporting evidence. Production uses the persistence indexes; do not deserialize the whole snapshot on each interaction.
2. Reserve space for required branch, transfer and uncertainty disclosures. If mandatory topology cannot fit, refuse the detailed graph and offer a smaller focus, a supported summary or paginated member list. Do not drop required edges because they exceed a count limit.
3. Stable pagination is appropriate for a structural membership list or a lexical-member index. It must not be presented as a complete control-flow graph. Omitted nodes must be disclosed with known counts when available; if counts are not known, say so. Where a graph is paged, show truthful boundary continuations or use the list fallback. Never connect visible predecessor and successor across omitted executable content without a proven derivation.
4. Bind the cursor to snapshot, scope, context, detail/ordering policy and budget; reject stale or mismatched cursors. Production should use authenticated opaque keyset cursors rather than the simple offsets in the reference verifier. Stable placement IDs do not depend on pages.
5. Distinguish budget omission, view filtering, unresolved reference, unsupported analysis and unanalysed scope. Budget omission concerns known model content, not source coverage. `Coverage` and `AnalysisGap` records remain the source of truth about analysis completeness. Counts are counts of known eligible records, not counts of all real software elements.

## 6. Implementation boundaries and validation

The projection service requests bounded immutable SIR reads through a repository port. Scope selection, member ordering, classification, navigation capabilities, summary eligibility and raw boundary inventory belong in the projection domain. The application orchestrates request validation and authorization. The layout layer assigns geometry; React Flow owns interaction/session state. Do not put scope or navigation properties back into SIR records.

`verify-navigation.ts` is a read-only reference and test runner against the actual bank-account SIR. It verifies source pins, direct-member selection for the tested lenses, stable ordering and page keys, summary member selection, and raw control-flow cut inventories. It intentionally accepts only a contextless fixture; contextual support filtering, authorization, valid placement route construction, specialist condition evaluation, boundary edge derivation, interaction state restoration, optimized querying and large-repository performance are not implemented or tested here. It reads a full fixture in memory; do not copy this strategy into production. The fixture itself is a source-scenario with partial behaviour coverage and is not production-admitted software knowledge.

From the repository root, with the previous mapping and SIR packages installed:

```sh
node --experimental-strip-types docs/design/projection/navigation/verify-navigation.ts .
```

Run strict TypeScript checking using the repository's installed Node typings and compiler. The previous registry remains unchanged. See [test-results.txt](test-results.txt) and [validation-results.json](validation-results.json). The diagrams are editable SVG design specimens, not generated outputs of a projection engine. Existing icon assets remain in `../assets/icons/`; no new computational kinds or icon variants are introduced.

## 7. Next deliverable

Relationship projection rules: preserve edge families and support IDs; define safe control-flow contractions and completion-state handling, cross-scope dependency/effect aggregation, boundary ports, and explicit unresolved/omitted disclosures. After that, establish the final typed projection output and inspector contracts. No application, ontology, canonical SIR or database changes are part of this package.
