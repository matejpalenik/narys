import type { HandoffRevision, HandoffStep } from "./HandoffView";
import type { ContextAction, ObservationPresentation, SourceExcerpt } from "./presentation";
import type { RevisionSide } from "./RevisionSwitch";
import type { SourceWalkthrough } from "./source-walkthroughs";
import type { MapRevision, OverviewNode, OverviewRelationship } from "./workspace-model";
import { componentScopes } from "./workspace-model";

const repository = "vercel/next.js";
const pullRequest = 81088;
export const nextPrefetchRevisions = {
  before: "4b0f74651e0d2b1b939fac8705c8122c292e0afc",
  after: "1c5f64b99329b88638b27c14b3984a74450724ea",
} as const;
const commits = nextPrefetchRevisions;
const link = "packages/next/src/client/app-dir/link.tsx";
const cache = "packages/next/src/client/components/segment-cache-impl/cache.ts";
const headers = "packages/next/src/client/components/app-router-headers.ts";
const renderer = "packages/next/src/server/app-render/app-render.tsx";
const navigation = "packages/next/src/client/components/segment-cache-impl/navigation.ts";

const followRequest = {
  id: "follow-prefetch-request", label: "Follow prefetch request", kind: "handoff",
} as const satisfies ContextAction;
const nodes = [
  { id: "link", name: "App Router Link", role: "Selects the prefetch strategy", element: "Component",
    identity: { family: "semantic", icon: "application" }, column: 0, row: 0, ports: ["right"] },
  { id: "cache", name: "Browser segment cache", role: "Requests and retains route data", element: "Component",
    identity: { family: "technical", kind: "database" }, column: 1, row: 0, ports: ["left", "bottom"] },
  { id: "render", name: "Server route renderer", role: "Produces the requested payload", element: "Component",
    identity: { family: "semantic", icon: "worker" }, column: 1, row: 1, ports: ["top"] },
] as const satisfies readonly OverviewNode[];
const relationships = [
  { id: "queue", from: "link", to: "cache", route: "across", label: "Prefetch strategy", kind: "data" },
  { id: "request", from: "cache", to: "render", route: "down", label: "Prefetch request", kind: "sync" },
] as const satisfies readonly OverviewRelationship[];
const scopes = componentScopes({ id: "system", label: "System overview", title: "System overview", kind: "overview" }, nodes);

function excerpt(side: RevisionSide, path: string, range: string, label: string, code: string): SourceExcerpt {
  return { path, range, label, code, href: `https://github.com/${repository}/blob/${commits[side]}/${path}#${range}` };
}

function observation(title: string, description: string, ...excerpts: [SourceExcerpt, ...SourceExcerpt[]]): ObservationPresentation {
  return { title, description, confidence: "supported", evidence: { kind: "available", excerpts } };
}

function step(id: string, kind: HandoffStep["kind"], item: ObservationPresentation, detail?: string): HandoffStep {
  return { id, kind, label: item.title, detail, observation: item };
}

function revision(side: RevisionSide) {
  const after = side === "after";
  const chooseMode: [SourceExcerpt, ...SourceExcerpt[]] = after
    ? [excerpt(side, link, "L750-L753", "The Runtime path requires both flags",
      "if (\n  process.env.__NEXT_CACHE_COMPONENTS &&\n  process.env.__NEXT_CLIENT_SEGMENT_CACHE\n) {"),
    excerpt(side, link, "L759-L761", "The true prop selects Runtime",
      "if (prefetchProp === true) {\n  return FetchStrategy.PPRRuntime\n}")]
    : [excerpt(side, link, "L366-L370", "The previous strategy for prefetch=true",
      "const fetchStrategy =\n  prefetchProp === null || prefetchProp === 'auto'\n    ? // We default to PPR. We'll discover whether or not the route supports it with the initial prefetch.\n      FetchStrategy.PPR\n    : FetchStrategy.Full")];
  const sendRequest = after
    ? excerpt(side, cache, "L1396-L1399", "Client marks a Runtime request",
      "case FetchStrategy.PPRRuntime: {\n  headers[NEXT_ROUTER_PREFETCH_HEADER] = '2'\n  break\n}")
    : excerpt(side, cache, "L1377-L1379", "Full skips the mode header",
      "if (fetchStrategy !== FetchStrategy.Full) {\n  headers[NEXT_ROUTER_PREFETCH_HEADER] = '1'\n}");
  const receiveRequest = after
    ? excerpt(side, renderer, "L297", "Server reads the Runtime value",
      "const isRuntimePrefetchRequest = headers[NEXT_ROUTER_PREFETCH_HEADER] === '2'")
    : excerpt(side, renderer, "L1532-L1534", "Server renders the regular Flight response",
      "} else if (isRSCRequest) {\n  return generateDynamicFlightRenderResult(req, ctx, requestStore)\n}");
  const renderResponse = after
    ? excerpt(side, renderer, "L1825-L1829", "Runtime value selects the renderer",
      "} else if (isRSCRequest) {\n  if (isRuntimePrefetchRequest) {\n    return generateRuntimePrefetchResult(req, res, ctx, requestStore)\n  } else {\n    return generateDynamicFlightRenderResult(req, ctx, requestStore)")
    : receiveRequest;
  const request = observation(after ? "Runtime request · mode 2" : "Full request · header omitted",
    after ? "The browser sends next-router-prefetch with value 2. The server reads that value and selects Runtime rendering."
      : "The browser sends the Full request without the prefetch mode header. The server uses ordinary Flight rendering.",
    sendRequest, receiveRequest, ...(after ? [renderResponse,
      excerpt(side, headers, "L7", "Shared request header name", "export const NEXT_ROUTER_PREFETCH_HEADER = 'next-router-prefetch' as const")] : []));
  const completeResponse = excerpt("before", cache, "L1430", "Cache records a complete response", "const isResponsePartial = false");
  const cachedResponse = after
    ? observation("Partial marker when needed", "The renderer marks a partial payload with x-nextjs-postponed. The browser cache reads that marker for Runtime prefetches.",
      excerpt(side, renderer, "L679-L681", "Server marks a partial response",
        "if (response.isPartial) {\n  res.setHeader(NEXT_DID_POSTPONE_HEADER, '1')\n}"),
      excerpt(side, cache, "L1457-L1463", "Cache reads partial status",
        "const isResponsePartial =\n  fetchStrategy === FetchStrategy.PPRRuntime\n    ? // A runtime prefetch may have holes.\n      !!response.headers.get(NEXT_DID_POSTPONE_HEADER)\n    : // Full and LoadingBoundary prefetches cannot have holes.\n      // (even if we did set the prefetch header, we only use this codepath for non-PPR-enabled routes)\n      false"),
      excerpt(side, headers, "L30", "Shared response header name", "export const NEXT_DID_POSTPONE_HEADER = 'x-nextjs-postponed' as const"))
    : observation("Full response", "This cache path records the Full payload as complete.", completeResponse);
  const outcome = after
    ? observation("Browser navigation", "On this cached-navigation path, a pending dynamic request tree triggers a follow-up for missing data.",
      excerpt(side, navigation, "L188-L197", "Navigation fetches data when a request tree is pending",
        "if (task !== null) {\n  const dynamicRequestTree = task.dynamicRequestTree\n  if (dynamicRequestTree !== null) {\n    const promiseForDynamicServerResponse = fetchServerResponse(\n      new URL(canonicalUrl, url.origin),\n      {\n        flightRouterState: dynamicRequestTree,\n        nextUrl,\n      }\n    )"))
    : observation("Browser navigation", "The Full payload is recorded as complete on this prefetch path.", completeResponse);
  const linkDecision = observation("App Router Link",
    after ? "For prefetch=true, both Cache Components and the segment cache must be enabled to select Runtime."
      : "On this segment-cache path, prefetch=true selects Full.", ...chooseMode);
  const browserCache = observation("Browser segment cache",
    after ? "Sends a Runtime request when that strategy is selected." : "Sends a Full request on this path.", sendRequest, ...chooseMode);
  const server = observation("Server route renderer",
    after ? "Dispatches the request marked Runtime to the Runtime renderer." : "Uses the ordinary Flight renderer on this path.", renderResponse);
  const summary = after
    ? "With both flags enabled, the browser requests Runtime prefetching. A partial payload can leave work for navigation."
    : "The browser requests a Full prefetch. The server returns a normal Flight payload for the browser cache.";
  const handoff: HandoffRevision = {
    summary, selected: "request",
    steps: [
      step("cache", "component", browserCache, after ? "Sends Runtime prefetch" : "Sends Full prefetch"),
      step("request", "connection", request),
      step("render", "component", server, after ? "Runtime renderer" : "Regular Flight renderer"),
      step("response", "connection", cachedResponse),
      step("navigation", "component", outcome, after ? "Can request missing data" : "Full payload in cache"),
    ],
  };
  const map: MapRevision = {
    commit: commits[side], relationships, scopes: scopes.map(item => item.id),
    observations: {
      link: linkDecision,
      cache: { ...browserCache, related: [followRequest] },
      render: { ...server, related: [followRequest] },
      queue: linkDecision,
      request: { ...request, related: [followRequest] },
    },
  };
  return { commit: commits[side], map, handoff, details: { summary } };
}

const before = revision("before");
const after = revision("after");

/** A hand-traced cross-boundary case using the target branch's integration pair. */
export const nextPrefetchWalkthrough: SourceWalkthrough = {
  diagrams: {},
  handoff: { mergeId: pullRequest, title: "Prefetch request handoff", revisions: { before: before.handoff, after: after.handoff } },
  workspace: {
    repository,
    branch: "canary",
    overviewScope: "system",
    nodes,
    scopes,
    initial: {
      map: after.map,
      merges: [{
        id: pullRequest,
        title: "Runtime prefetching",
        date: "Jul 31, 2025",
        revisions: { before, after },
        intent: {
          kind: "documented",
          text: "Prefetch request-time data and leave uncached work for navigation so the browser can cache the partial result.",
          reference: "Next.js PR #81088",
          href: "https://github.com/vercel/next.js/pull/81088",
        },
        deployment: { kind: "unconfirmed" },
      }],
    },
  },
};
