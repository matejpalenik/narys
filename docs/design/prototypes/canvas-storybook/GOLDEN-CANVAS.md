# Explore the Bank Account Golden Journey

The retained Architecture Canvas stories use the production workspace canvas and inspector with approved bank-account projection and inspector responses. The complete reference journey remains part of backend contract verification. [Golden journey manifest](../../projection/golden/journey.json)

```sh
pnpm install --frozen-lockfile
cd docs/design/prototypes/canvas-storybook
npm ci
npm run storybook
```

Open [Partial Coverage](http://127.0.0.1:6006/?path=/story/narys-architecture-canvas--partial-coverage). Open **Await save**, inspect **Persist bank account**, and select **Source** to see the pinned call at line 73. **Back** and **Forward** restore the focused scope and the inspector selection. [Repository overview](http://127.0.0.1:6006/?path=/story/narys-architecture-canvas--full-repository) starts from the service capabilities scene.

Run `npm run test:storybook -- --maxWorkers=2` from the Storybook package to verify the retained examples and the local golden contract tests.

## Archived prototype observations

The steps and results below describe the retired inline canvas and its local source capture.

1. Follow **Process bank account** to `execute`. Expand `execute`, **execute body**, and **Attempt account processing** from the canvas or Code map. The surrounding graph stays on the canvas at the current pan and zoom. To jump to a known component, search for it in the Code map and select the result.
2. Expand **Processing attempt**, **Process and handle failure**, and **Protected processing**. The requested-operations loop contains the frozen-withdrawal decision and the four dispatch cases. The persistence decision shows the no-operations, dry-run, and save alternatives.
3. Inspect **Persist bank account**. The inspector shows the written `this.repository.save` invocation, marks persistence as inferred, and reports the runtime target as unresolved. Open the source link to view the pinned call at line 73. The Files tab also links to the pinned file.
4. Open **Log attempt completion** inside **Process and handle failure**. A single cleanup region exposes separate `return-result`, `next-attempt`, `propagate-error`, and `handler-exception` transfers. Use the existing focus control to center on a node. **Clear focus** brings the surrounding branches back into view.

## Fixture and rendering coverage

`src/golden/full-repository.ts` connects the pinned service-capabilities scene and the exact executable body to the existing Full Repository data interface. It uses the fixture SHA-256 digest for the displayed source revision. The pinned bodies supply 86 executable nodes and 89 control-flow transitions. Containment and order come from SIR ownership and source order. The canvas retains canonical component and relationship IDs.

The shared graph accepts an optional card mapping and routing for nested control flow. Each transfer draws inside its closest shared open container. A transfer across child containers attaches to their headers, and its inspector identifies the original endpoints. Transfers with the same visible endpoints and equivalent meaning share an arrow. For example, **Exception · 14 paths** connects **Protected processing** to **Handle failure** and lists the 14 source transfers in the inspector. **Finally entry · 6 paths** connects the exception boundary to the shared cleanup region. Its inspector lists the original return, retry and error transfers. Resume transfers share an arrow per destination. **Error exit · 3 paths** bundles the retry loop’s direct cleanup exception and two finally-resume paths into **Propagate error**. The inspector exposes all three independently. The retry-limit throw has its own source card and transfer. Different decision outcomes and different destinations retain distinct arrows.

Within a container, the forward path reads down the main column. The layout uses the recorded transfers to identify a continuation, including one that leaves an expanded decision. A branch without a forward join can start beside its fork and expand in a separate lane. Its details do not set the main column’s vertical spacing. A branch that rejoins the flow stays in the layout that leads to the join. The canvas moves independent lanes sideways when necessary to avoid existing cards. The retry arrow loops back on the left. When a transfer leads into an open container, a short continuation from its header shows its entry point. Consecutive normal steps use short arrows, with a label that appears on hover or keyboard focus. Compact control points size to their labels. The optional missing-account branch shows error construction leading into the throw. The original Full Repository story uses its existing routing. Control points use their fixture roles, such as **Condition**, **Merge point**, or **Error exit**. **Propagate error** is the terminal rejection of `execute()`. Its inspector shows source for the incoming paths, including the retry-limit throw.

**Projection Diagnostics** contains the 22 pinned scenes, seven additional reference-projected scenes, the projection navigation replay, and budget examples. **Projection Components** displays all 15 registered projection kinds on the shared node card. These stories exercise the exact scene, placement and semantic-port adapter independently of the Full Repository presentation. The Golden Journey uses inline disclosure and the Full Repository focus controls. Its handles are the standard Full Repository connection handles. Projection-specific Back and Forward history, detail profiles, and port inspection are available only in the projection diagnostics where supported.

## Contract findings

| Area                      | Finding                                                                                                                                                                                                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Projection DTO            | The fixtures carry the identity, ownership, exact control flow, qualifiers, and coverage needed to draw the demonstrated map. The Full Repository adapter exposes the topology on one canvas.                                                                                           |
| Projection implementation | The pinned reference projector accepts empty expansion sets. An API serving this experience needs to return expanded scope membership and correctly reallocated visible endpoints and ports. The Storybook adapter derives containment offline from the pinned SIR.                     |
| Inspector contract        | The journey manifest supplies two overview responses. The inspected checkout lacks `inspector/src/model.ts`, `inspector/src/reference.ts`, both inspector schemas, and `inspector/fixtures/inspector-cases.json`. The full typed inspector contract and its 18 cases remain unverified. |
| Source evidence           | The fixture generator verifies the pinned file digest and source ranges. The inspector links to the authorized source at the recorded line. The save call establishes the invocation and its asynchronous context. Its concrete binding and database effect remain unresolved.          |
| Backend integration       | The fixture reads are local. Production integration needs immutable projection and inspector responses, stable scope and selection bindings, budgeted expansion and paging, and source evidence authorized for the pinned revision.                                                     |

## Archived verification

The interaction suite checks inline disclosure, the viewport and an adjacent card's position, independent sibling expansion, source evidence, keyboard focus return, and Files filtering. The capture script also checks that the exception summary and the nested withdrawal label fit inside their containers. It opens one of the 14 exception sources, checks the six finally-entry paths, inspects all three paths from the retry loop to the error exit, and measures the full annotated condition label. It checks that **True** branches to the right, **False** runs straight down, and opening the error branch keeps the next main card and viewport in place. It also opens evidence for the save and error exit. The narrow full-map fit uses the existing zoom controls for reading individual labels.

| Check                                                                    | Result                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Storybook typecheck and static build                                     | Passed                                                                                                                                                                                                                      |
| Golden contract suite                                                    | 9 tests passed                                                                                                                                                                                                              |
| Golden Journey, Full Repository, and node-card interaction suite         | 30 tests passed in desktop and narrow Chromium                                                                                                                                                                              |
| Chromium capture                                                         | Eighteen views captured. The missing-account branch expands to the right at a fixed viewport and the False continuation stays in place. The error exit arrow exposes all three loop paths, and the save link opens line 73. |
| Projection reference `npm test` with the app's pinned Ajv on `NODE_PATH` | 33 projection checks and 31 schema cases passed                                                                                                                                                                             |
| Fixture audit and regeneration checks                                    | 88 available pins, seven supplemental scenes, 77 source occurrences, and inline topology verified. Inspector artifacts listed above were unavailable.                                                                       |
| App checks                                                               | The changed canvas files pass ESLint. Dependency boundaries and 83 app unit tests passed. Repository-wide lint and typecheck reported errors in other SIR work in the checkout.                                             |
| `pnpm format:check`                                                      | The changed canvas files pass Prettier. The repository-wide check flags five separate SIR files.                                                                                                                            |

All 1,062 pre-existing working-tree entries and 1,001 recorded file hashes were preserved.

## Archived layout on Narys source

**Early Exits and Rejoins** opened `WorkspaceModelHead.restore`. An invalid generation threw from the side branch. On the main path, the optional assignment and the path that skipped it met at **Merge paths**, then shared the return.

**Full Narys Source** used the same canvas. Searching for `trackedBlob` opened a second callable from a different part of Narys. Search results included a source path for the application file and copies in research artifacts. **Files** browsed the whole capture, and the source link displayed coverage totals.

The capture uses Git-visible regular files from the local checkout, including uncommitted source. TypeScript analysis excludes the Storybook directory under `.narysignore`. The generator verifies source spans against the captured bytes and validates the exact scenes against the projection schema. It also supplies separately identified, statement-level previews for straightforward conditionals that the extractor currently records as source structure. Complex bodies remain browsable as source structure. Runtime dispatch between callables is outside this capture.

The generator analyzes bounded batches because a single snapshot of this checkout exceeds Node's string length limit during canonical serialization. The Storybook export combines the resulting scopes for navigation and loads individual groups onto the canvas on disclosure.

The checked capture contains 2,604 file paths and 567 analyzed TypeScript files. The focused interaction checks the side branch, the fixed position of the next main-path card, and the two arrows entering the merge. The repository interaction finds and opens two callables in different modules. In a separate Chromium run, opening the largest module rendered 379 canvas elements. The existing focus treatment reduces label contrast on surrounding cards in dense views. The repository story returns to its overview after the interaction.
