import type { DrillDownReview } from "./PostHogWorkflowTree";
import { drillDownDiagram, sourceAt } from "./drill-down-fixture";
import { nextPrefetchRevisions } from "./next-prefetch-walkthrough";

const repository = "vercel/next.js";
const linkPath = "packages/next/src/client/app-dir/link.tsx";
const cachePath = "packages/next/src/client/components/segment-cache-impl/cache.ts";
const renderPath = "packages/next/src/server/app-render/app-render.tsx";

const beforeLink = sourceAt(repository, nextPrefetchRevisions.before, linkPath, "L366-L370", "Legacy strategy selection for prefetch=true",
  "const fetchStrategy =\n  prefetchProp === null || prefetchProp === 'auto'\n    ? // We default to PPR. We'll discover whether or not the route supports it with the initial prefetch.\n      FetchStrategy.PPR\n    : FetchStrategy.Full");
const flags = sourceAt(repository, nextPrefetchRevisions.after, linkPath, "L750-L753", "Both flags enable Runtime",
  "if (\n  process.env.__NEXT_CACHE_COMPONENTS &&\n  process.env.__NEXT_CLIENT_SEGMENT_CACHE\n) {");
const runtimeStrategy = sourceAt(repository, nextPrefetchRevisions.after, linkPath, "L759-L761", "prefetch=true selects Runtime",
  "if (prefetchProp === true) {\n  return FetchStrategy.PPRRuntime\n}");
const fullStrategy = sourceAt(repository, nextPrefetchRevisions.after, linkPath, "L773-L781", "Earlier behavior remains the fallback",
  "} else {\n  return prefetchProp === null || prefetchProp === 'auto'\n    ? // In `clientSegmentCache`, we default to PPR, and we'll discover whether or not the route supports it with the initial prefetch.\n      // If we're not using `clientSegmentCache`, this will be converted into a `PrefetchKind.AUTO`.\n      FetchStrategy.PPR\n    : // In the old implementation without runtime prefetches, `prefetch={true}` forces all dynamic data to be prefetched.\n      // To preserve backwards-compatibility, anything other than `false`, `null`, or `\"auto\"` results in a full prefetch.\n      // (although invalid values should've been filtered out by prop validation in dev)\n      FetchStrategy.Full");
const beforeRequest = sourceAt(repository, nextPrefetchRevisions.before, cachePath, "L1377-L1381", "Full omits the mode header and sends the request",
  "if (fetchStrategy !== FetchStrategy.Full) {\n  headers[NEXT_ROUTER_PREFETCH_HEADER] = '1'\n}\ntry {\n  const response = await fetchPrefetchResponse(url, headers)");
const afterMode = sourceAt(repository, nextPrefetchRevisions.after, cachePath, "L1396-L1399", "Runtime mode sends header value 2",
  "case FetchStrategy.PPRRuntime: {\n  headers[NEXT_ROUTER_PREFETCH_HEADER] = '2'\n  break\n}");
const afterRequest = sourceAt(repository, nextPrefetchRevisions.after, cachePath, "L1410-L1416", "Send the request and reject a failed response",
  "const response = await fetchPrefetchResponse(url, headers)\nif (!response || !response.ok || !response.body) {\n  // Server responded with an error, or with a miss. We should still cache\n  // the response, but we can try again after 10 seconds.\n  rejectSegmentEntriesIfStillPending(spawnedEntries, Date.now() + 10 * 1000)\n  return null\n}");
const beforePartial = sourceAt(repository, nextPrefetchRevisions.before, cachePath, "L1430", "Full is treated as complete",
  "const isResponsePartial = false");
const afterPartial = sourceAt(repository, nextPrefetchRevisions.after, cachePath, "L1457-L1463", "Read the postponed header for Runtime",
  "const isResponsePartial =\n  fetchStrategy === FetchStrategy.PPRRuntime\n    ? // A runtime prefetch may have holes.\n      !!response.headers.get(NEXT_DID_POSTPONE_HEADER)\n    : // Full and LoadingBoundary prefetches cannot have holes.\n      // (even if we did set the prefetch header, we only use this codepath for non-PPR-enabled routes)\n      false");
const cacheWrite = "fulfilledEntries = writeDynamicRenderResponseIntoCache(\n  Date.now(),\n  task,\n  fetchStrategy,\n  response,\n  serverData,\n  isResponsePartial,\n  route,\n  spawnedEntries\n)";
const beforeWrite = sourceAt(repository, nextPrefetchRevisions.before, cachePath, "L1435-L1444", "Write the decoded response to the cache", cacheWrite);
const afterWrite = sourceAt(repository, nextPrefetchRevisions.after, cachePath, "L1468-L1477", "Write the decoded response to the cache", cacheWrite);
const beforeRender = sourceAt(repository, nextPrefetchRevisions.before, renderPath, "L1532-L1534", "Return ordinary Flight on this RSC path",
  "} else if (isRSCRequest) {\n  return generateDynamicFlightRenderResult(req, ctx, requestStore)\n}");
const modeRead = sourceAt(repository, nextPrefetchRevisions.after, renderPath, "L297", "The renderer recognizes Runtime mode 2",
  "const isRuntimePrefetchRequest = headers[NEXT_ROUTER_PREFETCH_HEADER] === '2'");
const afterRender = sourceAt(repository, nextPrefetchRevisions.after, renderPath, "L1825-L1831", "Dispatch Runtime and ordinary Flight separately",
  "} else if (isRSCRequest) {\n  if (isRuntimePrefetchRequest) {\n    return generateRuntimePrefetchResult(req, res, ctx, requestStore)\n  } else {\n    return generateDynamicFlightRenderResult(req, ctx, requestStore)\n  }\n}");
const runtimeRender = sourceAt(repository, nextPrefetchRevisions.after, renderPath, "L665-L673", "Run the final Runtime prerender",
  "const response = await finalRuntimeServerPrerender(\n  ctx,\n  generatePayload,\n  prerenderResumeDataCache,\n  renderResumeDataCache,\n  rootParams,\n  requestStore.cookies,\n  requestStore.draftMode,\n  onError");
const markPartial = sourceAt(repository, nextPrefetchRevisions.after, renderPath, "L679-L683", "Mark a partial response and return its Flight payload",
  "if (response.isPartial) {\n  res.setHeader(NEXT_DID_POSTPONE_HEADER, '1')\n}\n\nreturn new FlightRenderResult(response.result.prelude, metadata)");

const linkBefore = drillDownDiagram("Prefetch a route", "On this segment-cache path, a Link with prefetch={true} requests Full data.", [
  { id: "entry", kind: "entry", x: 240, y: 0, title: "Enter", detail: "Follow the explicit prefetch={true} path.", sources: [beforeLink] },
  { id: "request", kind: "call", kindLabel: "Full strategy", x: 240, y: 108, title: "Request prefetched data", detail: "The prior strategy selection maps true to Full. The browser sends a request without a prefetch mode header on this path.", sources: [beforeLink, beforeRequest] },
], [{ from: "entry", to: "request" }]);

const linkAfter = drillDownDiagram("Prefetch a route", "This slice follows prefetch={true} and the two flags that enable Runtime prefetching.", [
  { id: "entry", kind: "entry", x: 240, y: 0, title: "Enter", detail: "This graph follows the explicit true prop.", sources: [runtimeStrategy] },
  { id: "flags", kind: "decision", x: 240, y: 98, title: "Both feature flags enabled?", detail: "Runtime requires both Cache Components and the client segment cache.", sources: [flags] },
  { id: "full", kind: "return", x: 640, y: 98, title: "Select Full", detail: "For prefetch=true, the fallback still selects the Full strategy.", sources: [fullStrategy] },
  { id: "request", kind: "call", kindLabel: "Runtime strategy", x: 240, y: 203, title: "Request prefetched data", detail: "The Link chooses PPRRuntime for the true prop. The browser marks a request for this strategy with mode 2.", sources: [runtimeStrategy, afterMode] },
], [
  { from: "entry", to: "flags" }, { from: "flags", to: "full", label: "No", route: "side" },
  { from: "flags", to: "request", label: "Yes" },
]);

function browserRequest(after: boolean) {
  const request = after ? afterRequest : beforeRequest;
  const partial = after ? afterPartial : beforePartial;
  return drillDownDiagram("Request prefetched data",
    after ? "On this successful Runtime path, the segment cache sends mode 2 and reads whether the returned data is partial."
      : "On this successful Full path, the segment cache sends no mode header and records a complete response.", [
      { id: "entry", kind: "entry", x: 240, y: 0, title: "Enter", detail: after ? "Runtime adds the prefetch mode 2 header." : "Full omits the prefetch mode header.", sources: after ? [afterMode] : [beforeRequest] },
      { id: "render", kind: "call", kindLabel: "HTTP request", x: 240, y: 101, title: "Render route payload", detail: "The browser sends the prefetch request to the route renderer.", sources: [request, after ? modeRead : beforeRender] },
      { id: "partial", kind: "action", x: 240, y: 202, title: after ? "Read partial status" : "Mark response complete", detail: after ? "For Runtime, the browser uses the postponed header to determine whether the payload is partial." : "The Full payload is recorded as complete on this path.", sources: [partial] },
      { id: "write", kind: "database", x: 240, y: 303, title: "Write response to cache", detail: "Store the decoded route response with the effective strategy and partial status.", sources: [after ? afterWrite : beforeWrite, partial] },
    ], [{ from: "entry", to: "render" }, { from: "render", to: "partial" }, { from: "partial", to: "write" }]);
}

const renderBefore = drillDownDiagram("Render route payload", "The server returns ordinary Flight for this RSC request.", [
  { id: "entry", kind: "entry", x: 240, y: 0, title: "Enter", detail: "The server receives an RSC request.", sources: [beforeRender] },
  { id: "flight", kind: "return", x: 240, y: 108, title: "Return ordinary Flight", detail: "Generate the regular dynamic Flight response.", sources: [beforeRender] },
], [{ from: "entry", to: "flight" }]);

const renderAfter = drillDownDiagram("Render route payload", "For this RSC path, the server chooses a renderer from the request mode.", [
  { id: "entry", kind: "entry", x: 240, y: 0, title: "Enter", detail: "Parse the request headers.", sources: [modeRead] },
  { id: "mode", kind: "decision", x: 240, y: 98, title: "Prefetch mode is 2?", detail: "The prefetch header marks the request as Runtime when its value is 2.", sources: [modeRead, afterRender] },
  { id: "flight", kind: "return", x: 640, y: 98, title: "Return ordinary Flight", detail: "Without the Runtime flag, the existing dynamic Flight renderer handles the RSC request.", sources: [afterRender] },
  { id: "runtime", kind: "call", kindLabel: "Runtime renderer", x: 240, y: 204, title: "Render Runtime", detail: "The request returns through generateRuntimePrefetchResult.", sources: [afterRender] },
], [{ from: "entry", to: "mode" }, { from: "mode", to: "flight", label: "No", route: "side" }, { from: "mode", to: "runtime", label: "Yes" }]);

const runtime = drillDownDiagram("Render Runtime", "Runtime can return a partial payload. The response header tells the browser which result it received.", [
  { id: "render", kind: "action", x: 240, y: 0, title: "Run final Runtime prerender", detail: "The final pass receives the request cookies along with the prerender inputs.", sources: [runtimeRender] },
  { id: "partial", kind: "decision", x: 240, y: 102, title: "Payload partial?", detail: "The renderer checks the partial flag from the prerender result.", sources: [markPartial] },
  { id: "mark", kind: "action", x: 240, y: 207, title: "Set postponed header", detail: "Set the response’s postponed header when the payload is partial.", sources: [markPartial] },
  { id: "flight", kind: "return", x: 240, y: 311, title: "Return Flight payload", detail: "Return the Flight prelude and metadata in either case.", sources: [markPartial] },
], [
  { from: "render", to: "partial" }, { from: "partial", to: "mark", label: "Yes" },
  { from: "partial", to: "flight", label: "No · no header", route: "skip" }, { from: "mark", to: "flight" },
]);

const nextDiagrams = {
  prefetch: { before: linkBefore, after: linkAfter },
  request: { before: browserRequest(false), after: browserRequest(true) },
  render: { before: renderBefore, after: renderAfter },
  runtime: { before: null, after: runtime },
};

export const nextDirectReview: DrillDownReview = {
  merge: { repository, branch: "canary", id: 81088, url: "https://github.com/vercel/next.js/pull/81088", commits: nextPrefetchRevisions },
  tree: { id: "prefetch", title: "Prefetch a route", symbol: "LinkComponent", children: [
    { id: "request", title: "Request prefetched data", symbol: "fetchSegmentPrefetchesUsingDynamicRequest", children: [
      { id: "render", title: "Render route payload", symbol: "renderToHTMLOrFlightImpl", children: [
        { id: "runtime", title: "Render Runtime", symbol: "generateRuntimePrefetchResult", afterOnly: true },
      ] },
    ] },
  ] },
  initiallyExpanded: ["prefetch", "request", "render"],
  diagram: (id, side) => Object.entries(nextDiagrams).find(([scope]) => scope === id)?.[1][side] ?? null,
  target: (id, side, state) => {
    if (id === "prefetch" && state.id === "request") return "request";
    if (id === "request" && state.id === "render") return "render";
    if (id === "render" && side === "after" && state.id === "runtime") return "runtime";
  },
  before: { fallback: "render", detail: "Before the merge, this request used the ordinary Flight renderer." },
};
