# Golden canvas developer journey

**Version:** 0.1.0-draft.1  
**Scope:** Projection step 8 — an executable reference journey and editable visual acceptance specimens.  
**Inputs:** Approved SIR draft.3, projection and inspector draft.1, mapping, navigation and relationship policies. `journey.json` records exact input digests.

## Objective

Prove that a developer can move from a software capability to the actual callable, nested executable regions, branch behaviour, individual actions, control transfers and supporting evidence, without changing the meaning of the underlying software. This is a golden fixture for Codex and Storybook; it is not the production projection engine, an extraction test, or a runnable browser application.

The fixture is the existing bank-account example. It establishes a class, operation, callable, executable body and partial knowledge. It does **not** establish a complete banking system, deployed infrastructure, concrete repository implementation or live execution. All scenes are marked `fixture`. This work changes no ontology, SIR or prior projection/inspector contract.

![Golden journey overview](assets/00-journey-overview.svg)

## 1. Golden journeys

The logical journey has a common prefix. Open `service-capabilities`, inspect `Process bank account`, identify `execute` using the `ImplementedBy` association, then open its root body. Drill into the retry loop, its processing attempt, the exception boundary, and protected processing. These are navigation actions, not executable edges.

| Journey | Scene sequence | Main learning objective |
|---|---|---|
| Shared prefix | service-capabilities → body-detailed → retry-detailed → retry-body → exception-detailed → protected-processing | Understand operation, implementation and retry/exception structure. |
| A — operations | protected-processing → operations-detailed → iteration-body → skip-decision → skip-expanded | Understand collection traversal and frozen-withdrawal behaviour. |
| A — abstraction | skip-expanded → skip-collapsed or budget-fallback | Continue destination survives collapse; budget fallback is not an execution diagram. |
| A — dispatch | iteration-body → switch-detailed → withdraw-case | Preserve switch alternatives and actual domain invocation. |
| B — persistence | protected-processing → persistence-decision → processed-branch → dry-run-decision → save-branch → save-await | Understand conditional persistence, inspect unresolved call and exact source evidence. |
| C — cleanup | exception-detailed → cleanup-detailed → cleanup-collapsed | Understand pending completion tokens and independent cleanup error. |
| Diagnostic | body-exact | Verify the complete 89-transition fixture with an elevated budget, not default UX. |

`journey.json` is the authoritative journey manifest. Its step entries specify source and destination scenes, the selected visual node where applicable, canonical support IDs and whether the transition is a supported reference focus, reference reprojection, or target interaction. All fixture requests use direct anchors (`route: []`) because the existing fixture-only reference cannot validate a full navigation route. **Do not implement production navigation by bypassing route validation or fabricating client-side scope requests.**

### 1.1 Capability and callable

![Service capability](assets/01-service-capability.svg)

The actual architecture scene has three nodes and two distinct relationship witnesses: exposure and implementation. Selecting the operation exposes its actual input, declared outcome and implementing callable. `execute` is an alias in this scene. The `boundary-callable` inspector exposes its canonical body ID. The golden journey specifies the target `Open callable body` action; its canonical relation and root placement are verified, but production action generation and route handling must be implemented later.

### 1.2 Retry loop

![Retry loop](assets/07-retry-loop.svg)

The focused scene has six nodes and eight original transitions. The `Processing attempt` region is opaque, and the next-attempt transfer returns to the attempt-limit check. Three distinct failure transitions retain their individual endpoint identities. The exit alternatives represent the static fixture, not runtime counts or path-feasibility proof.

### 1.3 Branch and switch

![Branch collapse comparison](assets/02-branch-collapse.svg)

Both branch scenes share one scope identity. The expanded scene has four nodes and three transitions; the collapsed scene has three nodes, two visible transitions and one retained internal transition. Inspect the `continue` edge and port to see the same canonical source and destination. Collapse is a detail change in the focused reference, not a demonstration of implemented inline expansion.

![Withdraw case](assets/03-withdraw-case.svg)

The dispatch fixture preserves all four declared cases, the unmatched alternative and exception paths. The selected WITHDRAW case shows the invocation, explicit break and separate exceptional transfer. A call to `withdraw` does not imply a known target implementation in this fixture. Do not invent a follow-reference action.

### 1.4 Persistence and evidence

![Persistence invocation with inspector](assets/04-save-inspector.svg)

The save scene shows the invocation and await separately, each with its own exception transfer. The semantic role is inferred; target resolution is unresolved; a database effect is not established by the available source. No database or write edge may be added. The visual specimen combines the existing overview and the source response as an inspector composition, not a new transport DTO.

The evidence journey uses the already approved inspector requests: `save-overview` → `save-assertions` → `claim-support` → `claim-evidence` → `claim-source`. The final response is a verified source excerpt on line 73. The `record-evidence` route is separately available. The source verifier establishes the bytes, not the truth of every semantic claim.

### 1.5 Cleanup

![Finally cleanup ports](assets/05-cleanup-ports.svg)

The collapsed finally scene contains 10 nodes and 11 exact control-flow edges. The four completion tokens are `return-result`, `next-attempt`, `propagate-error`, and `handler-exception`. Multiple exceptional entries can share a token; the individual transitions remain independently identified. No internal connectivity is asserted between the boundary ports. Cleanup itself can fail and has a separate exceptional exit. Inspect each `finally-resume` edge to retrieve its exact original qualifier.

### 1.6 Budget fallback

![Member-list fallback](assets/06-budget-fallback.svg)

The deliberately restrictive reference request sets the edge budget to zero. The result is a two-member list and an accounting of three omitted incident transitions. The UI should explain that graph complexity was hidden, not claim that the source analysis is complete or that the omitted behaviour does not exist. Returning to the normal budget recovers the original focused graph.

## 2. Presentation contract for the golden experience

- **Header:** show immutable revision/fixture status, breadcrumb trail and focus title. Breadcrumbs express navigation context, not a new ownership relationship. Use the approved default budget of 24 primary components, 48 total nodes and 80 edges.
- **Canvas:** render registered primary kinds and variants, explicit aliases, exact semantic ports and edge families. Resolve icons through `../assets/icons/`; the SVG specimens use that approved library. Use a single icon and compact type label per card; semantic labels dominate technical identifiers. Do not introduce a database icon or confirmed effect merely from the persistence role.
- **Selection:** open the inspector; no new model request or agent execution beyond the applicable projection/inspector API. Loading, error, partial coverage and budget omission are distinct states.
- **Open focus:** resolve the registered canonical action and request a new pinned projection. Inline expansion, where supported, must preserve semantic endpoint ownership; it is not demonstrated by the reference fixtures.
- **Back:** restore the exact previous scene request, selection, expanded node IDs, viewport and inspector section. Do not reset the view to the root or silently switch revisions. Restore only authorized, still-valid state; fail explicitly if the underlying snapshot has become unavailable. The included ReturnFrames check is a small illustrative state model, not an implemented React Flow history store.
- **Inspect source:** follow a selection-bound citation through the authorized source endpoint. If source is unavailable, oversized or fails integrity verification, show the matching status rather than an invented excerpt. Inferred/established basis, source bytes verified and fixture producer must remain distinct.

Visual design choices in these specimens: neutral light canvas, compact card nodes, visible type labels, blue selection, purple abrupt-transfer and region accents, dashed red exception edges. These are reference geometry and presentation choices, not changes to the SIR or commitments to fixed pixel coordinates. Adapt to the application's theme, keyboard access and actual layout engine.

## 3. Acceptance criteria for implementation

| ID | User action or scenario | Acceptance condition | Current verification |
|---|---|---|---|
| GJ-01 | Inspect operation | Exact exposure and implementation witnesses; declared input/outcome present; no fictional infrastructure. | Reference scenes and inspector pairs |
| GJ-02 | Open callable body | Same canonical callable, exact root placement, pinned snapshot, validated route. | Canonical facts checked; route/action implementation pending |
| GJ-03 | Recursively open regions | Focus actions use actual canonical anchors; no call targets treated as children. | 16 focused transitions tested, including finally |
| GJ-04 | Change branch detail | Canonical continue transition and target unchanged; internal transition accounted for; no assumed reachability. | Reference exact scenes |
| GJ-05 | Inspect switch | Each declared case and unmatched alternative retained; break and exception edges preserve targets. | Reference scenes; Storybook interaction pending |
| GJ-06 | Inspect persistence | Inferred role, unresolved binding and no established database write shown independently. | Reference scene and inspector |
| GJ-07 | Inspect evidence | Support-specific source is authorized and verified; unrelated source denied; source verification distinct from claim basis. | Existing 18 inspector pairs reproduced; denial tests in inspector suite |
| GJ-08 | Inspect cleanup | Four completion tokens remain distinct; independent exceptional exit preserved; no input/output cross-product. | Reference scenes and inspector pairs |
| GJ-09 | Exhaust graph budget | Explicit fallback accounts for mandatory incident transitions; no silently truncated flow graph. | Reference member-list scene |
| GJ-10 | Return to previous view | Restore previous immutable scene, viewport, selection, expansion and inspector section. | Illustrative stack tested; browser integration pending |
| GJ-11 | Re-render identical input | Identical canonical projection and inspector payloads; geometry and selection cannot alter facts. | Deterministic reference regeneration; layout testing pending |
| GJ-12 | Inspect unavailable or incomplete knowledge | Missing analysis, unsupported resolution and hidden detail shown separately. | Reference DTOs; production states and UX tests pending |

## 4. Artifacts and regeneration

`journey.json` indexes 22 scenes and 20 journey transitions. Seven scene files are referenced from `../contract/fixtures/` without duplication; 15 additional scenes are in `fixtures/`. Two regenerated inspector overviews are embedded in the manifest; all 18 existing inspector pairs remain at `../inspector/fixtures/inspector-cases.json`. `diagram-index.json` maps exact scene specimens to their source scenes. SVGs include actual scene node/edge IDs in data attributes for exact graphs. The journey overview is a navigation-only specimen. Geometry is manually selected; these are not screenshots of a running React Flow app.

With all earlier packages installed in the repository:

```bash
cd docs/design/projection/golden
npm install
npm run typecheck
npm test
npm run test:schema
```

Run `npm run generate` only for intentional fixture updates. It regenerates the new serialized scenes and manifest; compare changes, review the canonical witnesses and revalidate the SVG specimens. Do not regenerate expected outputs silently during regression tests. The SVGs are editable design specimens and not generated by `npm run generate`.

## 5. Validation and limitations

See `validation-results.json`, `test-results.txt` and `schema-test-results.txt`. Local verification used Node 22.16.0 and TypeScript 5.8.3, and independently applied a Draft 2020-12 validator to the serialized scenes, requests and inspector pairs. The Ajv verification script is provided but not executed locally because the dependency was unavailable. The fixture reference deliberately rejects selected contexts, nonempty navigation routes and inline expansion. It also lacks authenticated pagination, specialist relationship derivation, a production query service, layout, browser interaction and large-repository performance tests. Existing SIR admission release gates remain outstanding.

This completes the golden journey specification. Next: define the Storybook implementation specification against these exact fixtures and acceptance criteria, including actual navigation actions, layout, accessibility, inspector states and interaction tests. Do not begin extraction pipeline or application implementation as part of this artifact.
