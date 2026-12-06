# Narys Storybook component audit

Scope covers the active Narys full-repository canvas, its component stories, and the shared primitives. Scores describe the checked Storybook implementation. The review applied the installed UI SDK guidance first, followed by the pinned Vercel Web Interface Guidelines. Native screen-reader sessions are reserved for later.

## Scores

Each score is out of 10. **Accessibility** covers semantics, focus, contrast and input alternatives. **States** covers supported states and verified interactions. **Responsive** covers reflow, touch target size and usability at the checked widths. **Foundation** covers reuse, consistency and the applicable UI SDK or shadcn contracts. **Locale** covers English, French, German and Czech, and direction where relevant. A 9 means the checked behavior passed with minor remaining review. An 8 marks a bounded gap in evidence or behavior. A 7 marks a visible limitation in one or more tested views. A dash means the category does not apply.

| Canvas and components | Accessibility | States | Responsive | Foundation | Locale | Evidence and remaining gap |
|---|---:|---:|---:|---:|---:|---|
| Full Repository | 8 | 9 | 8 | 9 | 9 | Search, expand, inspect, return, file lookup and focused-node controls work together. Overlapping graph layers still need manual contrast review. |
| Repository Graph | 8 | 9 | 8 | 8 | 9 | Edge names, selection, zoom, panning and keyboard reveal are covered. Dense labels can overlap when fitted. |
| Canvas Node | 8 | 9 | 8 | 9 | 9 | Inspect, expand, select, focus and movement are covered. The drag grip scales with the viewport. The Code Map and Focused Component Actions offer larger controls. |
| Focused Component Actions | 9 | 9 | 9 | 9 | 9 | Inspect and move targets measure at least 32 × 32 CSS pixels. Escape returns focus to the inspect or move trigger. |
| Direction Controls | 9 | 9 | 9 | 9 | 9 | All four directions dispatch the expected movement. The move dialog announces changes and restores focus. |
| Canvas Toolbar | 9 | 9 | 9 | 9 | 9 | Zoom limits, fit, pan, roving focus and UI SDK agent activation pass. |
| Canvas Navigation Actions | 9 | 9 | 9 | 9 | 9 | Clear and back actions invoke their callbacks. Full canvas coverage verifies the clear action. |
| Canvas Project Bar | 8 | 8 | 8 | 8 | 9 | Pinned and illustrative states render. A very long repository name can still truncate in the shared project bar. |
| Canvas Relationship Edge | 8 | 8 | 7 | 8 | 9 | Labels render in normal and dimmed states. Fit can place labels close together. Source relationships are also available in the inspector. |
| Canvas Handoff Edge | 8 | 8 | 7 | 8 | 8 | The visible relation appears in the accessible name and triggers the right destination. Targets scale with zoom. Fixture-action copy belongs to its source. |
| Canvas Region | 8 | 8 | 8 | 8 | 8 | Runtime, expanded workflow, loop and transaction variants render. Narrow views depend on graph pan and zoom. |
| Flow Handles | 9 | 9 | — | 8 | — | Routing endpoints are not keyboard stops or pointer targets. The graph overview test checks all endpoints. |
| Related Sources | 9 | 9 | 9 | 9 | 9 | Duplicate targets collapse, navigation works, and the section disappears when empty. |
| Source Evidence | 9 | 9 | 9 | 9 | 9 | Open, closed, missing link and unavailable states are covered. Code remains keyboard-scrollable and the pinned links keep their destination. |
| Source Inspector | 9 | 9 | 9 | 9 | 9 | Pinned and illustrative evidence render. Dependency tabs, narrow-screen focus, dismissal and focus return are covered. |
| Code Map Branch | 9 | 9 | 9 | 9 | 9 | Expanded, collapsed, focused and leaf rows have distinct states and names. |
| Canvas Search | 9 | 9 | 9 | 9 | 9 | Idle, matching and zero results render. Results update through keyboard, pointer and UI SDK agents. |
| Code Map | 9 | 9 | 9 | 9 | 9 | Disclosure, both views, files-only mode and return to overview are covered. |
| Expandable Workflow Canvas | 8 | 9 | 8 | 9 | 9 | Expanded and collapsed layouts compose correctly. On narrow screens, focus keeps the chosen node readable and preserves a separate fit action. |
| Repository Directory | 9 | 9 | 9 | 9 | 9 | Keyboard disclosure works. Folder names keep their source text and reading direction. |
| Repository File Index | 9 | 9 | 9 | 9 | 9 | Whole and scoped inventory, filtering, zero matches, and the last results page are covered. Focus moves to the first newly shown file. |
| Repository File Link | 9 | 9 | 9 | 9 | 9 | GitHub links preserve native navigation. The separate locate action keeps its button behavior. |
| Repository File Tree | 9 | 8 | 9 | 9 | 9 | Folder and file nesting render with disclosure semantics. Interaction coverage comes from the directory and file index stories. |
| Search Input | 9 | 9 | 9 | 9 | 9 | The wrapper uses the shared Input. Empty and filled states and accessible naming are covered. |

| Primitive | Accessibility | States | Responsive | Foundation | Locale | Evidence |
|---|---:|---:|---:|---:|---:|---|
| Button | 9 | 9 | 9 | 9 | — | Pointer, Enter, Space, agent activation, disabled state, icon target and six visual variants. |
| Link | 9 | 8 | 9 | 9 | — | Native anchor semantics and destination. Navigation stays local to the fixture. |
| Toggle | 9 | 9 | 9 | 9 | — | Pressed, unpressed, disabled, pointer and keyboard states. |
| Input | 9 | 9 | 9 | 9 | — | Label, controlled use in search, typing, agent changes, invalid, read-only and disabled states. |
| Collapsible | 9 | 9 | 9 | 9 | — | Open, closed and disabled states, with Enter and Space. |
| Segmented Control | 9 | 9 | 9 | 9 | — | Radio semantics, arrow selection, pointer selection and disabled item. |
| Tabs | 9 | 9 | 9 | 9 | — | Active tab, named panel, arrows, pointer and disabled tab. |
| Popover | 9 | 9 | 9 | 9 | — | Keyboard opening, Escape, explicit close and focus return. |
| Toolbar | 9 | 9 | 9 | 9 | — | Roving focus, disabled action, pointer and keyboard activation. |
| Badge | 9 | 8 | 9 | 9 | — | Passive shadcn surface with seven color tones plus a neutral tone. The status examples use distinct fills and visible labels. |
| Card | 9 | 8 | 9 | 9 | — | Passive shadcn header, content and footer. The shared Link supplies its navigation. |

Badge and Card are presentation primitives. React Flow owns graph coordinates, edge routing and viewport transforms. The catalog uses UI SDK for the interactive primitives and shadcn variants and surfaces for their appearance.

## Findings

- [src/narys-repository/Primitives/primitives.css:55](../../packages/ui/src/legacy/workspace/repository-canvas/narys-repository/Primitives/primitives.css#L55) — Fixed the destructive Button and Badge contrast. Axe measured 2.77:1 before the fix. Both variants now pass the browser gate.
- [src/narys-repository/Components/CanvasComponentActions.tsx:9](../../packages/ui/src/legacy/workspace/repository-canvas/narys-repository/Components/CanvasComponentActions.tsx#L9) — Added full-size inspect and move controls for a focused node. Choose the node in the Code Map to expose them without zooming or dragging.
- [src/narys-repository/Components/RepositoryFileIndex.tsx:54](../../packages/ui/src/legacy/workspace/repository-canvas/narys-repository/Components/RepositoryFileIndex.tsx#L54) — Fixed keyboard focus when more results are appended and the last-page button disappears.
- [src/narys-repository/Components/CanvasBendEdge.tsx:11](../../packages/ui/src/legacy/workspace/repository-canvas/narys-repository/Components/CanvasBendEdge.tsx#L11) — Axe can leave graph contrast inconclusive when labels overlap other layers. Text color checks and an accessible path through the Code Map and inspector cover part of this risk. The overlapping cases remain open.
- [src/narys-repository/Components/CanvasNode.tsx:64](../../packages/ui/src/legacy/workspace/repository-canvas/narys-repository/Components/CanvasNode.tsx#L64) — Compact node controls still scale down with graph zoom. Use the Code Map to expand and focus, and the focused component buttons to inspect or move at a fixed size.

## Verification

Run the following commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm --filter @narys/storybook exec playwright install chromium
pnpm --filter @narys/storybook typecheck
pnpm --filter @narys/storybook test:storybook
pnpm --filter @narys/storybook build
```

Vitest runs the active story catalog with axe at 320 and 1440 CSS pixels. Browser regressions also exercise the file index and inspector at 390, 768 and 1024 CSS pixels. The narrow keyboard regression uses forced colors and reduced motion. The four locale stories cover names, state changes and pinned links. The right-to-left story probes layout direction with English fixture text. Native screen-reader behavior and browser engines beyond Chromium remain outside this run.

## Carbon visual reference

The Storybook primitives use Carbon White colors and the existing IBM Plex Sans face. The shared controls use Carbon's productive size scale, including 32 px icon and search controls for dense canvas space and 40 px default buttons and inputs. Pressed buttons retain their selection behavior. The Content Switcher uses the high-contrast treatment, tabs use the line treatment, badges use read-only Tag styling, and cards use the Tile surface. These styles are applied to the existing UI SDK and shadcn primitives.

- [Color tokens](https://www.carbondesignsystem.com/building-blocks/foundations/color/tokens)
- [Button specifications](https://www.carbondesignsystem.com/building-blocks/core/components/button/specifications)
- [Text input specifications](https://www.carbondesignsystem.com/building-blocks/core/components/text-input/specifications)
- [Content switcher specifications](https://www.carbondesignsystem.com/building-blocks/core/components/content-switcher/specifications) and [Tabs specifications](https://www.carbondesignsystem.com/building-blocks/core/components/tabs/specifications)
- [Tag specifications](https://www.carbondesignsystem.com/building-blocks/core/components/tag/specifications) and [Tile specifications](https://www.carbondesignsystem.com/building-blocks/core/components/tile/specifications)
