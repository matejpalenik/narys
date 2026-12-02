import type { DrillDownReview } from "./PostHogWorkflowTree";
import { drillDownDiagram, sourceAt } from "./drill-down-fixture";
import type { ExpandableFlow } from "./expandable-flow";
import { nextDirectReview } from "./next-direct-drill-down";
import type { Explanation, FlowState } from "./posthog-purge-review";
import type { RevisionSide } from "./RevisionSwitch";

const { merge } = nextDirectReview;

const proof = {
  cacheCall: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1435-L1444", "Write the decoded response to the cache",
      "fulfilledEntries = writeDynamicRenderResponseIntoCache(\n  Date.now(),\n  task,\n  fetchStrategy,\n  response,\n  serverData,\n  isResponsePartial,\n  route,\n  spawnedEntries\n)"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1468-L1477", "Write the decoded response to the cache",
      "fulfilledEntries = writeDynamicRenderResponseIntoCache(\n  Date.now(),\n  task,\n  fetchStrategy,\n  response,\n  serverData,\n  isResponsePartial,\n  route,\n  spawnedEntries\n)"),
  },
  seedCheck: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1590-L1592", "Read seed data for each Flight item",
      "for (const flightData of flightDatas) {\n  const seedData = flightData.seedData\n  if (seedData !== null) {"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1629-L1631", "Read seed data for each Flight item",
      "for (const flightData of flightDatas) {\n  const seedData = flightData.seedData\n  if (seedData !== null) {"),
  },
  pathLoop: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1600-L1610", "Build the segment key from path pairs",
      "const segmentPath = flightData.segmentPath\nlet segmentKey = ROOT_SEGMENT_KEY\nfor (let i = 0; i < segmentPath.length; i += 2) {\n  const parallelRouteKey: string = segmentPath[i]\n  const segment: FlightRouterStateSegment = segmentPath[i + 1]\n  segmentKey = encodeChildSegmentKey(\n    segmentKey,\n    parallelRouteKey,\n    encodeSegment(segment)\n  )\n}"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1639-L1649", "Build the segment key from path pairs",
      "const segmentPath = flightData.segmentPath\nlet segmentKey = ROOT_SEGMENT_KEY\nfor (let i = 0; i < segmentPath.length; i += 2) {\n  const parallelRouteKey: string = segmentPath[i]\n  const segment: FlightRouterStateSegment = segmentPath[i + 1]\n  segmentKey = encodeChildSegmentKey(\n    segmentKey,\n    parallelRouteKey,\n    encodeSegment(segment)\n  )\n}"),
  },
  writeSeed: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1612-L1622", "Write this segment with its partial status",
      "writeSeedDataIntoCache(\n  now,\n  task,\n  fetchStrategy,\n  route,\n  staleAt,\n  seedData,\n  isResponsePartial,\n  segmentKey,\n  spawnedEntries\n)"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1651-L1661", "Write this segment with its partial status",
      "writeSeedDataIntoCache(\n  now,\n  task,\n  fetchStrategy,\n  route,\n  staleAt,\n  seedData,\n  isResponsePartial,\n  segmentKey,\n  spawnedEntries\n)"),
  },
  updateHead: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1632-L1633", "Update the head for this Flight item",
      "route.head = flightData.head\nroute.isHeadPartial = flightData.isHeadPartial"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1671-L1672", "Update the head for this Flight item",
      "route.head = flightData.head\nroute.isHeadPartial = flightData.isHeadPartial"),
  },
  finishCacheWrite: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1651-L1658", "Finish the cache write",
      "if (spawnedEntries !== null) {\n  const fulfilledEntries = rejectSegmentEntriesIfStillPending(\n    spawnedEntries,\n    now + 10 * 1000\n  )\n  return fulfilledEntries\n}\nreturn null"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1690-L1697", "Finish the cache write",
      "if (spawnedEntries !== null) {\n  const fulfilledEntries = rejectSegmentEntriesIfStillPending(\n    spawnedEntries,\n    now + 10 * 1000\n  )\n  return fulfilledEntries\n}\nreturn null"),
  },
  navigation: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/client/components/segment-cache-impl/navigation.ts", "L188-L202", "Fetch only when navigation has a pending request tree",
      "if (task !== null) {\n  const dynamicRequestTree = task.dynamicRequestTree\n  if (dynamicRequestTree !== null) {\n    const promiseForDynamicServerResponse = fetchServerResponse(\n      new URL(canonicalUrl, url.origin),\n      {\n        flightRouterState: dynamicRequestTree,\n        nextUrl,\n      }\n    )\n    listenForDynamicRequest(task, promiseForDynamicServerResponse)\n  } else {\n    // The prefetched tree does not contain dynamic holes — it's\n    // fully static. We can skip the dynamic request.\n  }"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/client/components/segment-cache-impl/navigation.ts", "L188-L202", "Fetch only when navigation has a pending request tree",
      "if (task !== null) {\n  const dynamicRequestTree = task.dynamicRequestTree\n  if (dynamicRequestTree !== null) {\n    const promiseForDynamicServerResponse = fetchServerResponse(\n      new URL(canonicalUrl, url.origin),\n      {\n        flightRouterState: dynamicRequestTree,\n        nextUrl,\n      }\n    )\n    listenForDynamicRequest(task, promiseForDynamicServerResponse)\n  } else {\n    // The prefetched tree does not contain dynamic holes — it's\n    // fully static. We can skip the dynamic request.\n  }"),
  },
  scheduler: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/client/components/segment-cache-impl/scheduler.ts", "L208-L220", "The browser schedules a prefetch task",
      "export function schedulePrefetchTask(\n  key: RouteCacheKey,\n  treeAtTimeOfPrefetch: FlightRouterState,\n  fetchStrategy: PrefetchTaskFetchStrategy,\n  priority: PrefetchPriority,\n  onInvalidate: null | (() => void)\n): PrefetchTask {\n  // Spawn a new prefetch task\n  const task: PrefetchTask = {\n    key,\n    treeAtTimeOfPrefetch,\n    cacheVersion: getCurrentCacheVersion(),\n    priority,"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/client/components/segment-cache-impl/scheduler.ts", "L211-L223", "The browser schedules a prefetch task",
      "export function schedulePrefetchTask(\n  key: RouteCacheKey,\n  treeAtTimeOfPrefetch: FlightRouterState,\n  fetchStrategy: PrefetchTaskFetchStrategy,\n  priority: PrefetchPriority,\n  onInvalidate: null | (() => void)\n): PrefetchTask {\n  // Spawn a new prefetch task\n  const task: PrefetchTask = {\n    key,\n    treeAtTimeOfPrefetch,\n    cacheVersion: getCurrentCacheVersion(),\n    priority,"),
  },
  routeTree: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L993-L998", "The cache can fetch route metadata on a miss",
      "export async function fetchRouteOnCacheMiss(\n  entry: PendingRouteCacheEntry,\n  task: PrefetchTask\n): Promise<PrefetchSubtaskResult<null> | null> {\n  // This function is allowed to use async/await because it contains the actual\n  // fetch that gets issued on a cache miss. Notice it writes the result to the"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/client/components/segment-cache-impl/cache.ts", "L1006-L1011", "The cache can fetch route metadata on a miss",
      "export async function fetchRouteOnCacheMiss(\n  entry: PendingRouteCacheEntry,\n  task: PrefetchTask\n): Promise<PrefetchSubtaskResult<null> | null> {\n  // This function is allowed to use async/await because it contains the actual\n  // fetch that gets issued on a cache miss. Notice it writes the result to the"),
  },
  headers: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/server/app-render/app-render.tsx", "L277-L282", "The server parses App Router request headers",
      "function parseRequestHeaders(\n  headers: IncomingHttpHeaders,\n  options: ParseRequestHeadersOptions\n): ParsedRequestHeaders {\n  const isDevWarmupRequest = options.isDevWarmup === true"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/server/app-render/app-render.tsx", "L285-L290", "The server parses App Router request headers",
      "function parseRequestHeaders(\n  headers: IncomingHttpHeaders,\n  options: ParseRequestHeadersOptions\n): ParsedRequestHeaders {\n  const isDevWarmupRequest = options.isDevWarmup === true"),
  },
  flight: {
    before: sourceAt(merge.repository, merge.commits.before, "packages/next/src/server/app-render/app-render.tsx", "L523-L528", "The server has an ordinary Flight renderer",
      "async function generateDynamicFlightRenderResult(\n  req: BaseNextRequest,\n  ctx: AppRenderContext,\n  requestStore: RequestStore,\n  options?: {\n    actionResult: ActionResult"),
    after: sourceAt(merge.repository, merge.commits.after, "packages/next/src/server/app-render/app-render.tsx", "L537-L542", "The server has an ordinary Flight renderer",
      "async function generateDynamicFlightRenderResult(\n  req: BaseNextRequest,\n  ctx: AppRenderContext,\n  requestStore: RequestStore,\n  options?: {\n    actionResult: ActionResult"),
  },
};

function prefetchStep(scope: string, side: RevisionSide, id: string): FlowState {
  const step = nextDirectReview.diagram(scope, side)?.states.find(item => item.id === id);
  if (!step) throw new Error(`Missing Next.js fixture step ${scope}/${side}/${id}`);
  return step;
}

const navigationSummary = "On a cache-backed navigation with a task, a dynamic request tree triggers a follow-up. This code is unchanged across the merge.";

function navigate(side: RevisionSide) {
  const sources = [proof.navigation[side]] as const;
  return drillDownDiagram("Navigate with cached data", navigationSummary, [
    { id: "pending", kind: "decision", x: 240, y: 0, title: "Pending dynamic request tree?", detail: "The cached-navigation task supplies a request tree when more server data is needed.", sources },
    { id: "fetch", kind: "call", x: 240, y: 108, title: "Fetch missing server data", detail: "The browser calls fetchServerResponse with the request tree and listens for the result.", sources },
    { id: "skip", kind: "return", x: 625, y: 0, title: "Skip the follow-up", detail: "A task with no pending dynamic request tree does not make this request.", sources },
  ], [
    { from: "pending", to: "fetch", label: "Yes" },
    { from: "pending", to: "skip", label: "No", route: "side" },
  ]);
}

function writeCache(side: RevisionSide) {
  return drillDownDiagram("Write cache segments", "This slice follows a Flight item through the browser’s cache writer.", [
    { id: "seed", kind: "decision", x: 240, y: 0, title: "Has seed data?", detail: "Only a Flight item with seed data enters the segment-key and cache-write block.", sources: [proof.seedCheck[side]] },
    { id: "path", kind: "action", x: 240, y: 104, title: "Build the segment key", detail: "Walk the path two entries at a time and encode each route key and segment into the cache key.", sources: [proof.pathLoop[side]] },
    { id: "store", kind: "database", x: 240, y: 209, title: "Write seed data", detail: "The cache writer passes the rebuilt key and the response’s partial status to writeSeedDataIntoCache.", sources: [proof.writeSeed[side]] },
    { id: "skip", kind: "return", x: 625, y: 0, title: "Skip seed write", detail: "This item skips the seed-data block. Other work, such as updating the head, remains outside this slice.", sources: [proof.seedCheck[side]] },
  ], [
    { from: "seed", to: "path", label: "Yes" }, { from: "seed", to: "skip", label: "No", route: "side" },
    { from: "path", to: "store" },
  ]);
}

const contextScopes = [
  { id: "scheduler", title: "Prefetch scheduler", symbol: "schedulePrefetchTask", detail: "The browser schedules prefetch work using a cache key and a fetch strategy." },
  { id: "routeTree", title: "Route tree fetch", symbol: "fetchRouteOnCacheMiss", detail: "The segment cache can fetch route metadata when the route entry is missing." },
  { id: "headers", title: "Request headers", symbol: "parseRequestHeaders", detail: "The server parses the incoming App Router headers before rendering." },
  { id: "flight", title: "Ordinary Flight renderer", symbol: "generateDynamicFlightRenderResult", detail: "The server retains its ordinary Flight renderer alongside Runtime." },
] as const;

function focusedDiagram(id: string, side: RevisionSide) {
  if (id === "navigation") return navigate(side);
  if (id === "write-cache") return writeCache(side);
  const context = contextScopes.find(item => item.id === id);
  if (context) return drillDownDiagram(context.title, context.detail, [
    { id: "context", kind: "entry", x: 240, y: 12, title: "Enter", detail: context.detail, sources: [proof[context.id][side]] },
  ], []);
  const diagram = nextDirectReview.diagram(id, side);
  if (!diagram || id !== "request") return diagram;
  const [header, ...headerContext] = prefetchStep("request", side, "entry").sources;
  return {
    ...diagram,
    states: diagram.states.map<FlowState>(state => {
      if (state.id === "write") return { ...state, title: "Write cache segments" };
      if (state.id !== "render") return state;
      return {
        ...state,
        kindLabel: "HTTP · Browser → Server",
        detail: side === "after" ? "The browser sends mode 2. The server reads the same header; follow the request to see which renderer it selects."
          : "The Full request omits the prefetch mode header. Follow the request to the server’s ordinary Flight path.",
        sources: [header, ...headerContext, ...state.sources],
      };
    }),
  };
}

export const nextFocusedReview: DrillDownReview = {
  ...nextDirectReview,
  tree: { id: "app-router", title: "App Router", children: [
    { id: "browser", title: "Browser", children: [
      { id: "prefetch", title: "Prefetch a route", symbol: "LinkComponent" },
      contextScopes[0],
      { id: "segment-cache", title: "Segment cache", children: [
        { id: "request", title: "Request prefetched data", symbol: "fetchSegmentPrefetchesUsingDynamicRequest" },
        { id: "write-cache", title: "Write cache segments", symbol: "writeDynamicRenderResponseIntoCache" },
        contextScopes[1],
      ] },
      { id: "navigation", title: "Navigate with cached data", symbol: "navigateUsingPrefetchedRouteTree" },
    ] },
    { id: "server", title: "Server", children: [
      contextScopes[2],
      { id: "app-renderer", title: "App renderer", children: [
        { id: "render", title: "Render route payload", symbol: "renderToHTMLOrFlightImpl", children: [
          { id: "runtime", title: "Render Runtime", symbol: "generateRuntimePrefetchResult", afterOnly: true },
        ] },
        contextScopes[3],
      ] },
    ] },
  ] },
  initiallyExpanded: ["app-router", "browser", "segment-cache", "server", "app-renderer", "render"],
  diagram: focusedDiagram,
  target: (id, side, state) => id === "request" && state.id === "write" ? "write-cache" : nextDirectReview.target(id, side, state),
  focus: {
    start: "prefetch",
    includes: ["prefetch", "request", "write-cache", "navigation", "render", "runtime"],
  },
  handoff: { scope: "request", step: "render", action: "Follow HTTP request to server" },
};

function expandableCacheWrite(side: RevisionSide): ExpandableFlow {
  const { states, transitions } = writeCache(side);
  const sources = [proof.pathLoop[side]] as const;
  const loop: ExpandableFlow = {
    states: [
      { id: "initialize-key", kind: "action", title: "Start at the root key",
        detail: "Initialize the segment key to ROOT_SEGMENT_KEY and start the index at zero.", sources },
      { id: "more-pairs", kind: "decision", title: "More path pairs?",
        detail: "Keep iterating while the index is below segmentPath.length.", sources },
      { id: "encode-pair", kind: "action", title: "Append the pair and advance",
        detail: "Read the route key and segment at i and i + 1, encode them into the accumulated key, then advance by two.", sources },
      { id: "key-ready", kind: "continue", kindLabel: "Loop exit", title: "Use the completed key",
        detail: "When the loop ends, pass the accumulated segment key to the seed-data write.", sources: [sources[0], proof.writeSeed[side]] },
    ],
    transitions: [
      { from: "initialize-key", to: "more-pairs" },
      { from: "more-pairs", to: "encode-pair", label: "Yes" },
      { from: "encode-pair", to: "more-pairs", label: "Next pair", route: "loop" },
      { from: "more-pairs", to: "key-ready", label: "No · key ready", route: "skip" },
    ],
    exit: "key-ready",
  };
  return {
    states: states.map(({ x: _x, y: _y, ...state }) => {
      if (state.id === "skip") return { ...state, row: 0, column: 1 };
      if (state.id === "path") return { ...state, kind: "loop", body: loop };
      return state;
    }),
    transitions,
    exit: "store",
  };
}

export const nextHybridReview: DrillDownReview = {
  ...nextFocusedReview,
  inlineFlow: (id, side) => id === "write-cache" ? expandableCacheWrite(side) : undefined,
};

export interface ExpandableStep extends Explanation {
  readonly id: string;
  readonly children?: readonly ExpandableStep[];
}

export function nextExpandableSteps(side: RevisionSide): readonly ExpandableStep[] {
  const after = side === "after";
  const request = prefetchStep("request", side, "entry");
  const render = prefetchStep("render", side, after ? "mode" : "flight");
  const responseStatus = prefetchStep("request", side, "partial");
  const navigation = proof.navigation[side];
  const pathLoop = proof.pathLoop[side];
  return [
    { ...prefetchStep("prefetch", side, "request"), id: "strategy", title: "Choose a prefetch strategy",
      detail: after ? "With both flags enabled, prefetch=true selects Runtime." : "On this path, prefetch=true selects Full.",
      children: after ? [
        { ...prefetchStep("prefetch", side, "flags"), id: "flags" },
        { ...prefetchStep("prefetch", side, "request"), id: "runtime-strategy", title: "Select Runtime" },
        { ...prefetchStep("prefetch", side, "full"), id: "full-strategy" },
      ] : [{ ...prefetchStep("prefetch", side, "request"), id: "full-strategy", title: "Select Full" }],
    },
    { ...request, id: "request", title: "Send prefetch request",
      detail: after ? "The browser sends prefetch mode 2 on the Runtime path." : "The Full request omits the prefetch mode header.",
      children: [
        { ...request, id: "request-header", title: after ? "Set prefetch mode 2" : "Omit the prefetch mode header" },
        { ...prefetchStep("request", side, "render"), id: "transmit", title: "Send the HTTP request" },
      ],
    },
    { ...render, id: "render", title: "Render a Flight response",
      detail: after ? "Mode 2 takes the Runtime path. The server marks a partial response." : "The server handles this request through ordinary Flight.",
      sources: after ? [...render.sources, ...prefetchStep("runtime", side, "mark").sources] : render.sources,
      children: after ? [
        { ...render, id: "mode" },
        { ...prefetchStep("render", side, "runtime"), id: "runtime",
          children: [
            { ...prefetchStep("runtime", side, "render"), id: "prerender" },
            { ...prefetchStep("runtime", side, "partial"), id: "partial-choice" },
            { ...prefetchStep("runtime", side, "mark"), id: "postponed" },
            { ...prefetchStep("runtime", side, "flight"), id: "flight-return", title: "Return Flight in either case" },
          ],
        },
        { ...prefetchStep("render", side, "flight"), id: "ordinary" },
      ] : [{ ...render, id: "ordinary" }],
    },
    { id: "write", title: "Store the response",
      detail: after ? "Read the partial marker and write the decoded segments into the cache." : "Store the Full payload as complete.",
      sources: [proof.cacheCall[side], ...responseStatus.sources],
      children: [
        { ...responseStatus, id: "partial-read" },
        { id: "flight-item", title: "For each Flight item with seed data", detail: "The cache writer skips the seed write when the item has no seed data.", sources: [proof.seedCheck[side]],
          children: [
            { id: "path-loop", title: "Walk segment path pairs", detail: "Build one cache key by walking each parallel-route key and segment pair.",
              sources: [pathLoop], children: [
                { id: "read-pair", title: "Read route key and segment", detail: "Read the values at i and i + 1.", sources: [pathLoop] },
                { id: "encode-pair", title: "Append the pair to the key", detail: "Encode the child segment key from the accumulated key and this pair.", sources: [pathLoop] },
                { id: "advance-pair", title: "Advance by two", detail: "The for loop advances to the next pair.", sources: [pathLoop] },
              ],
            },
            { id: "write-seed", title: "Write seed data with partial status", detail: "Store the seed data under the constructed segment key.", sources: [proof.writeSeed[side]] },
            { id: "update-head", title: "Update the route head", detail: "Both paths copy the Flight item's head and partial status to the route.", sources: [proof.updateHead[side]] },
          ],
        },
        { id: "cache-finished", title: "Finish the cache write", detail: "Once all Flight items are processed, reject any spawned entries still pending and return the result.", sources: [proof.finishCacheWrite[side]] },
      ],
    },
    { id: "nav", title: "Navigate with cached data",
      detail: navigationSummary, sources: [navigation], children: [
        { id: "pending", title: "Pending dynamic request tree?", detail: "The follow-up depends on the request tree for the navigation task.", sources: [navigation] },
        { id: "missing", title: "Fetch missing server data", detail: "Send a request using the pending dynamic request tree.", sources: [navigation] },
        { id: "no-missing", title: "Skip the follow-up", detail: "With no pending tree, this path skips the dynamic request.", sources: [navigation] },
      ],
    },
  ];
}
