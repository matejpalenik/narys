# Storybook implementation specification

**Version:** 0.1.0-draft.1  
**Scope:** Canvas projection step 9.  
**Status:** Proposed implementation specification, with a verified framework-independent renderer reference.  
**Authority:** The approved mapping, navigation, relationship, projection and inspector contracts, and the bank-account golden journey. The SIR remains authoritative for software knowledge.

## 1. Objective

Implement one production canvas that can consume any admitted `ProjectionScene` of a supported perspective, show its exact components and relationships, and permit deterministic exploration and evidence inspection. Use Storybook to develop and test that same renderer against the golden fixtures before integration with extraction or persistence. Storybook is a consumer, not a second application or a new model.

No new ontology, SIR record, projection kind, edge family or wire DTO is introduced here. Do not retain `StartingMap`, `FlowState`, `ExpandableFlow`, `ObservationView` or an independently authored graph as a compatibility authority for this canvas.

![Renderer responsibilities](assets/renderer-boundary.svg)

### Normative inputs

| Contract | Location | Use |
|---|---|---|
| Mapping and icons | `../mapping-registry.json`, `../assets/icons/` | Classification and icon keys |
| Navigation | `../navigation/README.md` | Scope, drill-down, history, budget |
| Edge policies | `../relationships/edge-policy.json` | Meaning, qualifiers, derivation and support |
| Projection DTO | `../contract/generated/model.ts`, request/scene schemas | Sole graph and membership transport |
| Inspector DTO | `../inspector/src/model.ts`, inspector request/response schemas | Selection and evidence transport |
| Golden journey | `../golden/journey.json` and referenced files | Exact fixtures and expected interactions |

`story-manifest.json` pins these sources and all 22 scene files. Existing contracts govern if a local design specimen disagrees. Do not hand-edit a generated type or alter a golden fixture to make a story pass. Resolve actual contract defects upstream, regenerate and record the reason.

## 2. Existing Narys implementation and reuse boundary

The supplied current-state audit (commit `84f4d3e`, report section 7) documents a managed full-repository canvas and a separate selected-path/merge comparison canvas. These findings concern that captured revision, not a fresh inspection of the live branch. The attached audit contains source excerpts under `docs/research/sir-current-state/source/`.

| Existing symbol or source | Decision |
|---|---|
| `ui/repository-canvas/narys-repository/Components/CanvasNode.tsx`, `CanvasRegion.tsx` | Retain card/region visual styling and layout primitives where independent of the legacy model; rewrite their data contracts. |
| `AlgorithmGraph.tsx` | Reuse React Flow viewport, measurement and interaction mechanics selectively; replace node/edge adaptation and identities. |
| `ExpandableWorkflowCanvas.tsx` | Reuse back/viewport and accessibility mechanics; replace its ownership, expansion, request and evidence interpretation. |
| `publication-graph.ts`, `workflow-relationships.ts`, `expandable-flow.ts` | Replace semantic conversion, nearest-visible-endpoint reassignment, self-edge deletion and endpoint-only aggregation. The projection service supplies already-projected topology. |
| `runtime-boundary-layout.ts` | Reuse only geometry primitives that can work on arbitrary typed scenes without using legacy classifications. |
| `CanvasSourceInspector.tsx`, `CanvasSourceEvidence.tsx` | Reuse shell, source display and copy controls; replace single-observation model with approved inspector sections. |
| `docs/design/prototypes/canvas-storybook/src/NarysRepositoryExtraction.stories.tsx`, `OperationalMergeReview.stories.tsx` | Supersede legacy map stories after the new fixture-driven implementation works. Keep old snapshots only as historical design references. |

The audit records endpoint-derived plain-flow edge IDs and grouping of non-flow links by ordered visible endpoints. These can lose parallel edge identity or conflate relationship meaning. Do not port these behaviors. See audit `publication-graph.ts:66–81,93–116,130–174`, `workflow-relationships.ts:29–108`, and `AlgorithmGraph.tsx:446–535`.

The audited app already uses `@xyflow/react`, React, Tailwind, Radix, Lucide, Ajv, Vitest and Playwright (see audited `apps/narys/package.json`). Keep the repository's pinned versions and UI tokens. Review the current checkout before changing dependencies. No specific new layout library version is prescribed.

## 3. Component composition and implementation placement

Implement these responsibilities within the new canvas/presentation slice. Proposed location: `apps/narys/src/feature/semantic-modelling/ui/canvas/`, using the actual repository convention of singular `feature` and the existing architecture skill. Codex may adjust the folder name to the approved bounded-context implementation specification, but not the boundaries. Do not create another semantic modelling domain in the UI.

```text
canvas/
  projection-client.ts           # authenticated projection/inspector transport
  projection-session.ts          # local session reducer/store and async request fencing
  renderer-registry.ts           # exhaustive kind dispatch; registered variant/icon lookup
  react-flow-adapter.ts          # projection -> renderer graph; no semantic derivation
  layout/
    layout-port.ts               # measured sizes + scene -> geometry
    architecture-layout.ts
    behaviour-layout.ts
    membership-layout.ts
  components/
    ProjectionCanvas.tsx         # public composition root
    CanvasToolbar.tsx
    CanvasBreadcrumbs.tsx
    CoverageDisclosure.tsx
    NodeFrame.tsx
    RegionFrame.tsx
    ControlPoint.tsx
    SemanticPort.tsx
    ProjectionEdge.tsx
    MemberList.tsx
    InspectorPanel.tsx
    InspectorSection.tsx
    SourceExcerpt.tsx
```

This is a suggested division of responsibilities, not a mandatory file-per-kind scaffold. Prefer reusable card and region primitives over duplicated implementations. The canonical generated contracts belong in a shared typed contract module consumable by backend and frontend; the actual domain and storage code remain outside React. Import or generate the contracts from the approved specification. Do not copy their declarations by hand.

### 3.1 Renderer registry

Use an exhaustive `Record<ProjectionKind, Renderer>` (or equivalent checked dispatch). Every registered kind has a component-family implementation. Unknown kind, incompatible record/variant, missing asset or invalid topology is a contract error, not an invitation to guess a generic service node.

| Renderer family | Approved projection kinds | Visual contract |
|---|---|---|
| Structural card / region | StructuralComponent, Resource | Compact card; expanded container when the scene supplies children. |
| Capability card | Operation, Callable | Type label, semantic name, supported contract/navigation. |
| Executable region | Sequence, Loop, Decision, Selection, BranchRegion, ExceptionBoundary | Compact region card; in detailed/expanded presentation preserve branch labels, ports and opaque-interior disclosures. A decision test may use a diamond, not an invented junction. |
| Action card | Action, ControlTransfer | Recognizable invocation, assignment, evaluation, await, return, throw, break and continue variants. |
| Abstraction | Summary | Distinct summary identity and membership disclosure; not an invented callable. |
| Boundary | BoundaryReference | Explicit alias; actual external endpoint, not duplicate primary ownership. |
| Junction | ControlPoint | Small, selectable synthetic point; never presented as a source statement. |

Variant and icon are different keys. Resolve the base icon through `recordKinds[recordKind].icon` where its variant matches the projected variant. For an eligible projected specialization, resolve the matching facet's `iconOverride` through the registry; incompatible facets fall back to the server-selected base variant with labels. Boundary aliases use the `BoundaryReference` icon. Do not construct filenames from `variant`: `branch` -> `branch-region.svg`, `junction` -> `control-point.svg`, `collection-iteration` -> `iteration.svg`. The same variant may have different icons as a specialist record or facet (e.g. database client). Resolve by the registered canonical kind/facet, not by global variant name. The previously approved 43 SVG assets remain authoritative. Use `currentColor` and safe local static assets. Semantic role icons are secondary; persistence does not change `CallSite` into a database.

### 3.2 Node anatomy

![Selected persistence invocation and inspector](../golden/assets/04-save-inspector.svg)

- Header: type, optional specialist classification and supported semantic role with its basis. Semantic display name dominates. Use a code signature only when it is present in the applicable transport/inspector response; no guessed signature.
- Body: the supplied label and mode; source/uncertainty/status affordances. Show represented membership counts only when known. Distinguish partial analysis from hidden interior.
- Controls: click selects, an explicit expand/collapse button changes inline expansion, open-focus opens a scope, follow-reference navigates to another canonical target. Only show supported actions; never make every card expand or every invocation navigable. Inspecting a node is always separate from navigating it.
- Ports: exact projected ports remain distinct, including on collapsed opaque regions. Place controls outside overlapping handles. Relationship-only nodes may use generic graphical anchors; these are not canonical semantic ports.
- Use the existing shadcn/Radix-style shell and design tokens, neutral cards, compact type labels, SVG icon library and consistent selection outline. Prefer a single compact node header; extra facts go into the inspector rather than expanding card text indefinitely. Avoid animation implying live execution. Avoid layout shifts on selection.

## 4. React Flow adapter contract

The adapter receives only a validated `GraphScene`. For a member-list response, render the list rather than reconstruct a graph. `src/render-reference.ts` illustrates the data mapping without React Flow imports or layout.

| Projection data | Renderer mapping |
|---|---|
| `node.id` | React Flow `id`, never `primaryId` or `canonicalId` |
| `node.kind`, `node.variant` | Registered renderer dispatch and styling |
| `parentNodeId` | Visual parent placement (only when provided and valid); never infer from a reference edge |
| `port.id` | Exact semantic handle ID; retain owning `nodeId`, endpoint and transition |
| `FlowEdge.id` | Exact React Flow edge ID |
| `sourcePortId`, `targetPortId` | `sourceHandle`/`targetHandle`; resolve actual node IDs via ports |
| `RelationEdge.id` | Exact edge ID |
| `sourceNodeId`, `targetNodeId` | Exact visual endpoints; preserve complete contributions |
| `FlowEdge.qualifier` | Branch/case label, exceptional or abrupt styling, cleanup token; no route semantics derived from geometry |
| `sourceStatus`, coverage and disclosures | Separate fixture, coverage and omission UI |

No new edges from sibling order, source order, geometric proximity, target names, semantic role, transitive closure or parent nesting. No implicit composition inferred from calls. Do not remap endpoints on expand/collapse in the renderer; use the replacement server-produced scene and its explicit port ownership. Do not deduplicate by source and target or by canonical identity. Distinct placements and exact edge IDs are required for inspector selection. Preserve self-edges explicitly emitted by projection. Local collapse of a branch must not delete its outgoing continue transfer or synthesize a shortcut. Validate scene identity and request binding before adaptation.

Keep all transport data read-only. React Flow measurements, drag offsets, selection and layout are separate data owned by the UI. Do not send React Flow changes back as SIR mutations. Disable user-created/deleted graph links; this is a software exploration canvas, not an editor of canonical facts. Manual positions may be supported locally but are not persisted software knowledge.

## 5. Layout and edge routing

![Exact parallel cleanup edges](assets/parallel-cleanup-edges.svg)

Use a layout service behind a small port: graph plus measured node sizes, port geometry and layout options in; positions, sizes, edge bend points and fit bounds out. No domain classification or semantic filtering. Prefer a deterministic hierarchical/layered algorithm for the initial implementation, with explicit support for compound regions, multi-edges, cycles and fixed port ordering. Evaluate the existing geometry code first. If insufficient, evaluate a layered layout library (e.g. ELK) using the golden fixtures, with a pinned version, rather than implementing a general graph layout engine. This is a recommendation, not a dependency decision.

| Scene mode | Layout strategy |
|---|---|
| Membership | Ordered cards or compound membership groups; no execution arrows merely to align elements. |
| Architecture | Horizontal layered structure and communication relationships; stable tie-break by projection ID. Cycles use geometric back-edges, not removed topology. |
| Control flow | Prefer top-to-bottom normal path; branch siblings separated; loop back-edges, exception routes and cleanup ports have distinguishable lanes. Use qualifiers supplied by the edge and inspector; layout must not claim path feasibility or execution frequency. |

Algorithm steps: (1) establish parent-first visual groups from explicit placements; (2) render or measure cards and ports; (3) sort stable inputs by IDs, using an explicit supplied membership order where relevant; (4) assign coordinates and route each exact edge independently; (5) apply local offsets and recompute incident routes; (6) render and keep viewport anchored. If measurement is pending, show loading/placeholder geometry and avoid displaying misleading edges. Recompute React Flow handle internals after changes to measured port positions. Geometry may optimize routing order but must not reverse semantic arrow direction or omit edges to break cycles. If an engine cannot preserve required topology, fail visibly and request a smaller scope or membership fallback through the projection service.

Use visible labels, direction markers and distinct stroke patterns; color is a secondary cue. For parallel edges with identical source/target nodes (the finally fixture has three distinct outgoing transitions to `Propagate error`), assign separate lanes, exact handles, keyboard/list entries and independently selectable targets. An optional visual bundle is allowed only if the projection explicitly emits an aggregate with correct contributions; do not aggregate control flow. A collapsed region stays opaque: port pairing or line proximity does not assert internal reachability.

Proposed UX defaults: 24 primary nodes, 48 total nodes, 80 edges (existing approved projection defaults); explicit diagnostic full-body story has higher budget. Set initial fit after measurement once. On inline expansion retain the expanded component's screen anchor when feasible and adjust nearby geometry; do not refit the entire scene on every expand, selection or inspector response. On focused navigation fit the new scope once. On Back restore saved viewport and local offsets after geometry settles. Browser size and measured typography can change geometry; deterministic scene identity is independent of geometry. Visual regression should pin browser, viewport, font availability, theme, layout engine version and animation state, not expect coordinates to match illustrative SVGs pixel-for-pixel.

## 6. Session and interaction model

![Navigation and asynchronous commit](assets/navigation-session.svg)

Keep one session per workspace/snapshot. Store the exact committed `ProjectionScene` and request, pending request identity/epoch, selected placement/edge/port/member, active inspector section and citation request parameters, expanded IDs (from the committed request), viewport, local offsets and return frames. Store selection by the approved inspector selection kind and ID, not by arbitrary DOM element or canonical ID. Persist only bounded safe session preferences; no source evidence or authorization tokens in browser persistence. Use the existing query/cache mechanism with complete workspace, revision, request, schema and policy keys. The UI client validates transport schema and response bindings, not ontology facts. The server still authorizes each projection, navigation and inspector request.

| Event | Required behavior |
|---|---|
| Select node, edge, port, member | Open inspector, request overview for exact snapshot/scene/selection. Do not change projection or call extraction. |
| Open focus / follow reference | Use a supported navigation action; resolve a validated server route. Save current frame only on successful new-scene commit. Never turn a reference into a child. |
| Expand inline / collapse | Request new scene with exact expanded placement set. Commit replacement topology atomically; preserve eligible selection and anchor. If route/action unsupported, show focused navigation instead. |
| Detail, perspective, budget, page | Request explicit reprojection; never convert a member page to an execution graph. Keep cursor bound to exact request and authorized scope. |
| Back | Reauthorize and validate saved immutable frame, then restore exact request, selection, inspector/citation state, viewport and offsets. If unavailable, keep current scene and explain; do not pop until successful. |
| New revision available | Offer an explicit action to switch. Do not silently rebase history or replace the current revision. |
| Loading / failure | Preserve last committed scene where safe, identify pending operation, allow retry/cancel. Invalid or unauthorized content must not be shown. |

Cancel superseded requests when possible and additionally fence asynchronous commits by a monotonic request epoch and exact expected request, policy, snapshot and route. Inspector requests have a separate epoch, scoped to current scene/selection/section/citation. On scene change, selection change, Back, sign-out or workspace change invalidate affected epochs. Ignore late responses; abort alone is insufficient. Verify exact response bindings before committing. A saved frame must be reauthorized before restoration. The reference checks epoch, scene, snapshot and selection only; they are not production authorization or full request matching.

Callable-body navigation is a release requirement: the golden `service-capabilities` scene has `execute` as a boundary alias and the current transport gives it no navigation action. Implement server-side route/action generation based on `ImplementedBy` and the actual callable root. Do not hard-code a production button that constructs a direct-anchor request from fixture IDs. In Storybook, a fixture-only scripted target transition may demonstrate the intended journey, clearly labelled as a target interaction and kept outside the production adapter. Inline expansion similarly requires new canonical projection responses, not client-only reparenting. Add an admitted test scene with a real expanded parent and explicit endpoint ownership before claiming inline expansion works.

## 7. Inspector and layout of the workspace

Use one `InspectorPanel` shell; route sections through the approved seven inspector section requests. Load overview on selection; load members, subjects, assertions, supports, evidence and source on demand. Retain the selected claim/citation and section per frame. A source excerpt appears only after verified, selection-bound response; render as escaped source text, not markup. Distinguish verified source bytes, assertion basis, evidence origin, support producer and unresolved facts. Show unsupported/failed/oversized source status as supplied, not a fabricated excerpt. No raw file-path reads from the client. A relation with multiple contributions must support inspection of each witness; never use the first witness as if it represented the whole edge. A selected port identifies its exact endpoint and transition. No AI request occurs during projection, layout, navigation or inspection.

Desktop: toolbar and breadcrumbs above the canvas, small status area, pannable/zoomable main canvas, inspector dock on the right, and optional member/list access. Prefer collapsible panel, width in a responsive range (initial design target 320–400 px desktop), not a full-screen overlay by default. On constrained screens use a sheet or list-first view without removing evidence access. Inspector open/close preserves viewport anchor; Escape closes inspector and returns focus to trigger. All labels and details are accessible in list form.

## 8. Accessibility and interaction quality

Target WCAG 2.2 AA in production (acceptance target, not a certification). Use semantic controls and visible focus. Each node has a readable name including type and semantic name; alias/summary and uncertainty are explicit. Use a roving focus model or navigable list for scene nodes and edges. Tab moves between regions/controls; Enter selects; distinct buttons perform expand, focus and follow; Escape dismisses inspector; keyboard-accessible Back and fit controls. Provide non-drag alternatives to pan/zoom and navigation; no keyboard trap in the graph or inspector. Announce loading, error, budget fallback and scene changes through restrained live regions. Preserve focus on successful navigation and restore it on Back. Use text + patterns/icons rather than color alone. Respect reduced motion, theme contrast, text zoom, source wrapping/scrolling, pointer/touch targets and keyboard-only evidence drill-down. Provide an accessible relationship/member list even for dense graphs. Do not assume canvas keyboard support alone satisfies these requirements; exercise real browser tests and manual keyboard checks.

## 9. Storybook implementation and acceptance gates

Use the existing Storybook workspace under `docs/design/prototypes/canvas-storybook/` if still appropriate; import the production presentation components into stories. No production imports from Storybook, no paid agent calls, no live source/network dependency for fixture stories. `story-manifest.json` is the authoritative manifest of 22 scenes, 20 journey transitions and 18 original inspector cases. Do not create a hand-authored replacement graph. Load the exact serialized DTOs and validate against the generated schemas using the pinned Ajv adapter. A fixture client may resolve fixture paths and replay precomputed inspector responses; reject unknown requests, scope bindings and selections instead of inventing outputs. Explicitly identify target-only interactions. Fixture-only clients must not ship to production.

| Story group | Required coverage |
|---|---|
| Component atlas | All 15 projection kinds; eligible base and facet variants from registry; compatible and incompatible role annotations; compact/expanded modes, aliases and synthetic points. Use registry-driven presentation specimens for types absent from the bank fixture, label them as visual-only and do not claim new source facts. |
| Golden scenes | All 22 manifest scenes; full-body diagnostic separately labelled. 21 normal/fallback scene visual regressions plus light/dark representative variants. |
| Developer journeys | Three routes from capability to operation branches, persistence/evidence and cleanup; back navigation, selection, budget change. Use target-only marker for missing callable-body action until implemented. |
| Inspector | All 18 original request/response cases; exact edge/port selection, roles and claim evidence, source verification status. |
| Fault and interaction states | Loading, empty, error/invalid payload, partial coverage, unresolved target, budget fallback, source unavailable/integrity failure, expired snapshot, late response, keyboard navigation, parallel selection. Fault cases are explicit scenario stimuli, not fabricated canonical findings. |

### Acceptance test matrix

| ID | Test | Required result |
|---|---|---|
| SB-01 | Contract and registry pins | Fail on incompatible schema/policy/assets; all 15 kinds exhaustively dispatched. |
| SB-02 | Renderer identity | Render every supplied node/edge/port exactly once; verify IDs and endpoint ownership. No endpoint-derived ID. |
| SB-03 | Parallel edges and cleanup | 11 edges in collapsed finally; all four resume tokens; three independent outgoing transitions to error, each inspectable; no implied port connectivity. |
| SB-04 | Golden focus | All 20 steps; verified callable-body route and canonical anchors. No client route fabrication. |
| SB-05 | Inline expansion | Server returns children, parents and exact ports; expanded/collapsed branch preserves original continue destination, no duplicate primary placement. Add actual expanded-parent fixture. |
| SB-06 | Inspector | Reproduce 18 pinned cases; inferred persistence, unresolved concrete target, no write edge; source exact excerpt. |
| SB-07 | Back / async fencing | Restore full frame after success; failed load does not destroy history; stale scene/selection responses ignored. |
| SB-08 | Budget / coverage | Member-list response is list-only; omitted known transitions and analysis gaps distinct; no silent topology drop. |
| SB-09 | Layout | No unintended card overlaps, clipped actionable text, lost handles, hidden edge labels or indistinguishable parallel hit targets on representative default-budget scenes. Test resize and measured ports. |
| SB-10 | Accessibility | Keyboard-only complete journeys and evidence access, visible focus, screen-reader names, alternative list, contrast/reduced-motion and automated accessibility checks. |
| SB-11 | Security boundary | Unauthorized/mismatched requests rejected, arbitrary paths not read, fixture data clearly labelled and inaccessible as production publication. |
| SB-12 | Integration | Same React Flow renderer in Storybook and production, no old publication conversion or `StartingMap` authority; authorized live client passes tests with actual SIR. |

Run the pure contract/renderer tests first, component and Storybook interaction tests second, visual regression and browser tests third, then production integration tests. Use the repository's existing Vitest and Playwright conventions. The manifest lists target coverage, not tests already implemented. Add an accessibility test runner or use the existing one after inspecting the current Storybook setup; do not assert accessibility conformance without evidence. Use local fixture requests, not a live extraction as a UI test prerequisite.

## 10. Implementation sequence (for Codex)

1. Reuse/create shared compiled transport and icon registry; validate scene/inspector inputs and exact bindings. Write failing renderer mapping tests first.
2. Implement renderer primitives, explicit semantic ports, edge labels and lossless React Flow adapter. Start with `skip-expanded`, `skip-collapsed`, `cleanup-collapsed`, `service-capabilities`, and `save-await`.
3. Implement mode-aware layout, compound groups, stable geometry and accessible list. Test parallel routes and resize.
4. Implement session store, inspector sections and request fencing; Storybook fixture client and target-only journey harness.
5. Implement actual projection navigation including callable-body route, real inline expansion, authorized pagination and source retrieval in the application. No fixture shortcut in production.
6. Run all golden/fault stories, accessibility and browser acceptance gates. Replace the old canvas adapter and wire the production projection client. Remove unused legacy graph conversion and compatibility paths only when their replacement is working.

Do not start a parallel UI redesign unrelated to this contract. Do not implement new extraction logic from within this stage. Revision comparison and agent-progress overlays remain separate future projections, not hardcoded node types.

## 11. Reference validation and limitations

`src/render-reference.ts` and `src/verify-storybook.ts` are pure TypeScript reference checks. Run after installing the preceding packages at their agreed locations:

```sh
cd docs/design/projection/storybook
npm install
npm run typecheck
npm test
```

The included results cover the exact pinned 22 scenes, their lossless adapter mapping, registry asset resolution, selection bindings, history copy and epoch fencing, and isolated invalid topologies. They do not execute React Flow, Storybook, CSS, layout, browser interaction, screen-reader checks, live endpoints or server authorization. The fixtures remain contextless, partial and not production-admitted. There is no new runtime UI code in this archive. The proposed folder structure, initial inspector width and layout algorithm direction are design decisions for implementation. Existing production dependencies were inspected in the audit; current checkout and package availability are not verified here. See [validation-results.json](validation-results.json) and [test-results.txt](test-results.txt).

The canvas design is complete at the specification/reference level. The next design phase is the structural and semantic extraction pipeline. The acceptance gates above still apply before release.
