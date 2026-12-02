---
title: "Generating source-backed views for real merges"
date: 2026-11-29
scope: feature
status: complete
---

# Generating source-backed views for real merges

## 1. Summary

The two Storybook walkthroughs are feasible with the pinned source Narys already collects. Flask #4692 principally needs a presentation of facts the checker already produces. Narys #5 also needs a bounded TypeScript check that establishes which result causes an early return and which reaches the merge worker.

Next.js #81088 tests a different limit. The landed change spans 109 files, including 41 production files. Five targeted source files are enough to inspect its main client–server handoff, but the current reader does not reach four of them when started at the App Router link. Even with all five supplied, the checker finds call changes without establishing the handoff. A focused canvas is feasible for this case. Generating it requires both targeted evidence discovery and checks for relationships such as a request header written in one component and interpreted in another. [Landed Next.js comparison](https://github.com/vercel/next.js/compare/4b0f74651e0d2b1b939fac8705c8122c292e0afc...1c5f64b99329b88638b27c14b3984a74450724ea)

## 2. Research question and scope

Can Narys generate an overview, a component responsibility, a before-and-after behavior view, and pinned evidence for one consequential path in a real merge? What additional capabilities does that require when a path crosses several parts of a large repository?

The exercise replayed the existing static analysis and traced one larger merge by hand. The proposed first implementation generates one focused walkthrough for an architecture-changing merge in the selected area. The Next.js case tests the design and identifies follow-up work. This report proposes scope for approval.

## 3. Standards and authoritative guidance

- **Architecture views.** Use a C4-style component view to orient the engineer. Give each drill-down a question it can answer, consistent with ISO/IEC/IEEE 42010. Retain the parent-facing input, output, and control when opening the next level, as in the NIST functional model. Keep the source traceable from every material step. [Architecture-view research and standards](2026-11-29-source-backed-architecture-views.md)
- **Source support.** Use the target branch immediately before and after integration. Check both sides of a change and retain only decisive excerpts with repository, full commit, path, and lines. Apply the existing source support labels, publication transaction, and access checks. [SPEC-006–009 and SPEC-020–024](../../SPEC.md#3-observable-behavior) · [ADR-0019](../adr/adr-0019-revision-bound-evidence.md) · [ADR-0020](../adr/adr-0020-first-slice-source-checks.md)

## 4. Findings

### What the current pipeline can already establish

| Acceptance case | Result of the static replay | Work required for the walkthrough |
| --- | --- | --- |
| **Narys #5** · `03a86bc08f0f47f14d0761df2368fad945c8606b` → `f072516b7548543578fec7687c068dd9914e998c` | The reader retrieved 23 files before and 25 after. Both inventories include the runtime and the worker that defines its outcomes. The checker found 8 → 11 focused relationships, including the added merge-worker call, with zero affected-behavior findings. | Establish the return value binding, the `processed` guard and early return, and the fall-through after `idle`. Check the worker's result producers so the view explains that a recorded job failure can also return `processed`. [Runtime before](https://github.com/matejpalenik/narys/blob/03a86bc08f0f47f14d0761df2368fad945c8606b/apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts#L58-L64) · [Runtime after](https://github.com/matejpalenik/narys/blob/f072516b7548543578fec7687c068dd9914e998c/apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts#L72-L87) · [Failure outcome](https://github.com/matejpalenik/narys/blob/f072516b7548543578fec7687c068dd9914e998c/apps/narys/src/feature/architecture/application/analysis-worker.ts#L145-L153) |
| **Flask #4692** · `c356c6da5f25ba70bd53448ff1d1bf6ad6967fd5` → `67310ab49613be97a121053dfbbced14657b96eb` | The checker processed the retained pinned-source fixture. It found 27 → 59 focused relationships and established the transfer from `jsonify()` to the JSON provider, the default provider, its configuration binding, and the default serializer. | Project these facts onto one responsibility and comparison. Preserve the distinction between the configured provider and Flask's default provider. [Flask pinned evidence](2026-11-27-flask-merge-reference-case.md#4-findings-and-expected-canvas) |

The Narys replay used exact local Git objects behind a read-only GitHub response adapter. The Flask replay used the existing retained source fixture. The current #5 publication test uses shortened source with real revision IDs. Acceptance should use the full pinned runtime and worker files. The Flask publication integration test already defines a worker-to-SQLite-to-read exercise, including a synthetic claim about `orjson` that the checked source contradicts. These replays exercised the reader and checker, without a model or publication run. [Checker](../../apps/narys/src/feature/architecture/infrastructure/analysis/integration-source-checker.ts) · [Publication tests](../../apps/narys/tests/integration/merge-publication.test.ts)

The two generated comparisons should answer distinct engineering questions. For #5, **when does merge analysis get a turn?** Before, dispatch returns the starting-map worker's result. After, it returns on `processed` and dispatches merge work on `idle`. For Flask, **who owns JSON response construction?** Before, `jsonify()` constructs the response. After, it delegates to the application-configured provider. The answers should use the same evidence interaction. [Narys dispatch after #5](https://github.com/matejpalenik/narys/blob/f072516b7548543578fec7687c068dd9914e998c/apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts#L72-L87) · [Flask source correspondence](2026-11-27-flask-merge-reference-case.md#source-correspondence-check)

### Larger case · Next.js #81088

The squash landed at `1c5f64b99329b88638b27c14b3984a74450724ea`, whose sole parent is `4b0f74651e0d2b1b939fac8705c8122c292e0afc`. The landing changed 109 files and added 4,466 lines while removing 234. Sixty-eight changed files are under `test/`. GitHub's tree inventory contains 1,487 supported source files in `packages/next/src` at each pin. [PR](https://github.com/vercel/next.js/pull/81088) · [Landed commit](https://github.com/vercel/next.js/commit/1c5f64b99329b88638b27c14b3984a74450724ea)

| Replay input | Reader result | Checker result |
| --- | --- | --- |
| All of `packages/next/src` | Rejected at both revisions. The selected area exceeds the current 80-file cap. | No comparison from that input. |
| App Router `link.tsx` as the selection | 25 files per side, roughly 292–294 KB. It reached the link. The cache, server renderer, navigation consumer, and shared header declarations were outside the result. | Incomplete comparison. It reported 15 → 16 focused relationships, two classified changes, and zero behavior findings or responsibility transfers. |
| Five hand-selected pinned files in the same package | Supplied directly to the checker, using 252,971 bytes before and 268,941 after. | Complete for the supplied inputs. It found 141 → 170 relationships and 45 classified changes, with zero behavior findings or responsibility transfers. |

The replay used the repository's public GitHub tree inventories and raw source verified against the tree's Git blob hashes. The existing reader ran against an HTTP response adapter. The curated set comprised the link, cache, renderer, navigation, and shared headers. A complete checker result here describes its supplied comparison input. It gives no coverage guarantee for the rest of the package. The navigation consumer is unchanged in the merge and supplies decisive context for what happens on click. [Reader](../../apps/narys/src/feature/architecture/infrastructure/github/github-api.ts) · [Navigation at the integrated revision](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/client/components/segment-cache-impl/navigation.ts#L177-L202)

A separate after-side parser replay added the scheduler and relevant test and configuration files. All ten supplied files fit under 360 KB and parsed successfully. They yielded 756 direct calls. The parser emitted no call facts from the callback-based end-to-end test. This shows why a larger call map would still omit useful evidence about observable outcomes. [Source extraction](../../apps/narys/src/feature/architecture/infrastructure/analysis/source-revision.ts) · [Pinned Next.js test](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/test/e2e/app-dir/segment-cache/prefetch-runtime/prefetch-runtime.test.ts#L366-L407)

### What the larger canvas could show

**System overview › App Router › Link prefetch › Before / After › Pinned source**

The overview shows the components involved in the selected behavior and gives each one a responsibility. Opening App Router takes the reader to a single change. Opening the request arrow shows where the browser writes the prefetch mode and where the server interprets it. Selecting a stage keeps the same position when switching revisions.

```mermaid
flowchart LR
    Link["App Router Link<br/>Select a prefetch strategy"]
    Cache["Browser segment cache<br/>Request and retain route data"]
    Render["Server route renderer<br/>Produce the prefetch payload"]
    Link -->|"enqueue prefetch"| Cache
    Cache -->|"prefetch request"| Render
    Render -->|"rendered data and partial marker when present"| Cache
```

**When can a link prefetch request-time data, and when does navigation need a follow-up?**

| Stage | Before the merge | After the merge |
| --- | --- | --- |
| Choose the strategy | In the segment-cache path, `prefetch={true}` selects **Full**. [Pinned link code](https://github.com/vercel/next.js/blob/4b0f74651e0d2b1b939fac8705c8122c292e0afc/packages/next/src/client/app-dir/link.tsx#L358-L370) | It selects **Runtime** when Cache Components and the segment cache are enabled. The Full strategy remains available through the explicit opt-in in this revision. [Pinned flags and switch](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/client/app-dir/link.tsx#L747-L783) |
| Handoff to the server | Full omits the prefetch mode header. The server takes the ordinary Flight render path for the request. [Request writer](https://github.com/vercel/next.js/blob/4b0f74651e0d2b1b939fac8705c8122c292e0afc/packages/next/src/client/components/segment-cache-impl/cache.ts#L1355-L1381) · [Server dispatch](https://github.com/vercel/next.js/blob/4b0f74651e0d2b1b939fac8705c8122c292e0afc/packages/next/src/server/app-render/app-render.tsx#L1529-L1534) | A Runtime prefetch carries `Next-Router-Prefetch: 2`. The server reads that value and dispatches to runtime prefetch rendering under the applicable configuration. [Request writer](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/client/components/segment-cache-impl/cache.ts#L1389-L1410) · [Header parser](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/server/app-render/app-render.tsx#L289-L302) · [Server dispatch](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/server/app-render/app-render.tsx#L1823-L1830) |
| Use the result | This cache path records the Full response as complete. [Cache write](https://github.com/vercel/next.js/blob/4b0f74651e0d2b1b939fac8705c8122c292e0afc/packages/next/src/client/components/segment-cache-impl/cache.ts#L1424-L1443) | The renderer can produce a partial response. On the focused cached-navigation path, a pending dynamic request causes a follow-up for missing data. The pinned tests specify cases for a cookies page with missing content and a cookies-only page with no click-time request. [Partial marker writer](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/server/app-render/app-render.tsx#L641-L683) · [Marker reader](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/client/components/segment-cache-impl/cache.ts#L1457-L1477) · [Navigation consumer](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/packages/next/src/client/components/segment-cache-impl/navigation.ts#L177-L202) · [Partial case test](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/test/e2e/app-dir/segment-cache/prefetch-runtime/prefetch-runtime.test.ts#L366-L407) · [Cookies-only test](https://github.com/vercel/next.js/blob/1c5f64b99329b88638b27c14b3984a74450724ea/test/e2e/app-dir/segment-cache/prefetch-runtime/prefetch-runtime.test.ts#L474-L499) |

On the canvas, keep the strategy, request handoff, and result visible. Put flag expressions, wire values, and rendering internals behind the corresponding stage. The source panel for the request arrow opens the writer, the parser, and the server dispatch at the selected pin. Mark an untraced stage at the point where it limits an answer. This is a hand-assembled candidate view. The linked tests were inspected as source.

## 5. Alternatives and trade-offs

| Option | Trade-off |
| --- | --- |
| Filter or group the existing calls | Reuses today's analysis and can improve orientation. The #5 and Next.js replays show that the filtered result would still leave the deciding branch or boundary unexplained. |
| Project a checked behavior from a bounded slice | Reuses current merge, source, and publication plumbing. Each new relationship type needs a check and negative cases. Missing proof creates a local boundary in the view. |
| Index the whole repository and recover all component relationships | Could improve discovery for many use cases. It would add ingestion, identity, invalidation, and access-control work ahead of evidence that this interaction helps. The targeted Next.js replay found a much smaller source set for one question. |

## 6. Conclusions and recommendations

### Proposed first implementation

| Step | Change | Exit evidence |
| --- | --- | --- |
| **1. Establish the two acceptance comparisons** | Feed exact pinned sources through the ordinary merge worker and checker. Define the statements the view must support at each revision. Use the existing Flask test data and exact Git objects for #5. | A replay captures the checked statements, unresolved parts, and source anchors on each side. The fixture supplies source and merge metadata. The application generates the view data. |
| **2. Generate one checked walkthrough** | Add a bounded TypeScript pattern for a resolved result binding, enum discriminant, early return, and fall-through. Use the existing Flask provider checks. Select a supported candidate from the merge's confirmed changes. A scenario records the trigger, owning components, and steps or outcomes. Each material node and edge references the checked claim IDs that support it at the relevant side. | #5 distinguishes processed and idle, including the recorded-failure case. Flask explains responsibility before and after and qualifies the default. A shadowed binding stays unconfirmed. Changing a guard with the same call targets changes the checked outcome where supported. Standalone behavior churn remains outside the architecture feed under SPEC-006. |
| **3. Publish and render the generated view** | Return an optional walkthrough from the existing merge comparison read. Validate each claim reference against its workspace, comparison side, and revision. Publish with the existing transaction. Retain the existing single-range observations and resolve several authorized observations for a step that needs several excerpts. Render the overview, component, side toggle, and evidence action through the workspace. | Browser replay from Recent merges to the same selected step on both sides, using the generated data. A view without a walkthrough keeps the structural comparison. Evidence stays available at the earlier pin after recheck. Test authorization, old rows, independent later merges, and interrupted publication using the existing properties and conformance cases. |

Start with deterministic candidate selection for the two supported patterns and keep it independent of repository and PR names. Reuse component identities and the selected area from the checked map. Derive the displayed responsibility from the boundary or outcome the walkthrough can support. A model may later rank questions or propose a path to inspect under the approved inference routing. Only checked statements earn the source support label. Return the reason for a missing or partial walkthrough when it affects the selected question. [Worker](../../apps/narys/src/feature/architecture/application/merge-analysis-worker.ts) · [View contract](../../apps/narys/src/feature/architecture/view-contract.ts) · [Disclosure](../verification/PROP-001-revision-bound-disclosure.md) · [Atomic publication](../verification/PROP-002-atomic-publication.md) · [Map advancement](../verification/PROP-003-contiguous-map-advancement.md)

### Larger-system follow-up

1. **Test targeted discovery.** Start with a changed entry point and changed-file metadata. Read the smallest source set that follows its named relationships at both pins, including relevant unchanged definitions or consumers. For #81088, follow the shared header definitions to the writer and consumer, then follow the partial result to navigation. Set the experiment's file, byte, link-depth, and time budgets before running it. Record which link stopped each search.
2. **Check the handoff.** Establish a narrow request contract from the header constant, value written, value interpreted, and the resulting branch. Add the partial-result and navigation path only if the checker can establish the marker and outcome at the selected revision. Use the hand-traced view as a comparison oracle. Track links found, unresolved links, unsupported statements, cost, and stable results across replays.
3. **Check comprehension separately from extraction.** Give engineers the current call view, a concise source-linked comparison, and the layered view for the same question. Ask who picks the mode, when the mode changes, when navigation fetches again, and which pinned lines establish the handoff. Record correctness, time to answer, and time to find evidence. A partial view must let readers identify the scope of the answer. Use those results to decide whether the canvas and the cross-boundary extractor warrant further development.

The first scope decision is whether to make one checked walkthrough per qualifying merge the initial deliverable, using the two existing stories as acceptance cases. Keep #81088 as a separate discovery and comprehension experiment. A broader system map or additional check types can follow the results.

## 7. Limitations and open questions

- The current replay establishes static checker behavior. It does not measure end-to-end publication latency, generated canvas usability, or the quality of automatically chosen component boundaries.
- The larger slice was selected by hand and covers one question about one Next.js merge. The source provides a design and extraction benchmark. No Next.js test run or deployment observation was part of this exercise.
- A selected area can have several equally important changes. The first implementation needs a visible explanation of what the walkthrough covers. An evaluation set with additional merges should determine when ranking or more than one walkthrough helps.

## 8. Sources

- Narys source and accepted decisions. [Specification and conformance](../../SPEC.md) · [Architecture](../../ARCHITECTURE.md) · [Experience](../../EXPERIENCE.md) · [Source walkthrough stories](../design/prototypes/canvas-storybook/src/SourceWalkthrough.stories.tsx) · [Architecture-view standards research](2026-11-29-source-backed-architecture-views.md)
- Narys #5. [Pull request](https://github.com/matejpalenik/narys/pull/5) · [Local publication test definitions](../../apps/narys/tests/integration/merge-publication.test.ts)
- Flask #4692. [Pull request](https://github.com/pallets/flask/pull/4692) · [Pinned-source reference case](2026-11-27-flask-merge-reference-case.md)
- Next.js #81088. [Pull request](https://github.com/vercel/next.js/pull/81088) · [Landed revision comparison](https://github.com/vercel/next.js/compare/4b0f74651e0d2b1b939fac8705c8122c292e0afc...1c5f64b99329b88638b27c14b3984a74450724ea) · [Before tree inventory](https://api.github.com/repos/vercel/next.js/git/trees/0fd0dacd037f5703af949cf85d67298e2bb33314?recursive=1) · [After tree inventory](https://api.github.com/repos/vercel/next.js/git/trees/50a9a537baa83fcf1567e1d8909009af51827dfb?recursive=1)
