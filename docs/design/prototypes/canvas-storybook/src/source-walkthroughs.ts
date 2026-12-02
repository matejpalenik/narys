import { flaskReview, flaskSourceUrl } from "./flask-reference";
import type { HandoffPresentation, HandoffStep } from "./HandoffView";
import type { ContextAction, ObservationPresentation, SourceEvidence, SourceExcerpt } from "./presentation";
import type { RevisionSide } from "./RevisionSwitch";
import type { ScenarioDiagram } from "./ScenarioMap";
import type { MapRevision, OverviewNode, OverviewRelationship, WorkspacePresentation, WorkspaceScope } from "./workspace-model";
import { componentScopes } from "./workspace-model";

/** Supplies the shared workspace and the exact scenarios it can display. */
export interface SourceWalkthrough {
  readonly workspace: WorkspacePresentation;
  readonly diagrams: Readonly<Partial<Record<string, ScenarioDiagram>>>;
  readonly handoff: HandoffPresentation;
}

const overview = {
  id: "system", label: "System overview", title: "System overview", kind: "overview",
} satisfies WorkspaceScope;

function scope(merge: number, componentId: string, label: string): WorkspaceScope {
  return { id: "scenario", label, title: label, kind: "implementation", comparisonMerge: merge, parentId: overview.id, componentId };
}

function map(
  commit: string,
  relationships: readonly OverviewRelationship[],
  observations: MapRevision["observations"],
  flow: string,
  selected: string,
  scopes: readonly WorkspaceScope[],
): MapRevision {
  return {
    commit,
    observations,
    relationships,
    scopes: scopes.map(item => item.id),
    flows: { scenario: { id: flow, label: "Scenario", observation: selected } },
  };
}

function source(first: SourceExcerpt, ...rest: SourceExcerpt[]): SourceEvidence {
  return { kind: "available", excerpts: [first, ...rest] };
}

function observation(title: string, description: string, evidence: SourceEvidence): ObservationPresentation {
  return { title, description, confidence: "supported", evidence };
}

function handoffStep(
  id: string, kind: HandoffStep["kind"], item: ObservationPresentation, detail?: string,
): HandoffStep {
  return { id, kind, label: item.title, detail, observation: item };
}

const workerRepository = "matejpalenik/narys";
const workerRevisions = {
  before: "03a86bc08f0f47f14d0761df2368fad945c8606b",
  after: "f072516b7548543578fec7687c068dd9914e998c",
} as const;
const runtime = "apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts";
const startingMapWorker = "apps/narys/src/feature/architecture/application/analysis-worker.ts";

function workerPin(side: RevisionSide, path: string, range: string, label: string, code: string): SourceExcerpt {
  return { path, range, label, code, href: `https://github.com/${workerRepository}/blob/${workerRevisions[side]}/${path}#${range}` };
}

const beforeDispatch = source(workerPin("before", runtime, "L58-L62", "The starting-map result is returned",
  "return await worker.runDueWork({\n  now: input.now ?? Date.now(),\n  signal,\n  workspaceId: environment.NARYS_WORKSPACE_ID,\n});"));
const processed = workerPin("after", runtime, "L72-L73", "The result controls dispatch",
  "const initial = await worker.runDueWork(run);\nif (initial.kind === WorkerRunKind.processed) return initial;");
const mergeCall = workerPin("after", runtime, "L85", "Dispatch to the merge worker", "return await merges.runDueWork(run);");
const idle = workerPin("after", startingMapWorker, "L74-L75", "Idle means no starting-map job was leased",
  "const lease = this.deps.jobs.leaseDue(input.now, input.workspaceId);\nif (lease === undefined) return { kind: WorkerRunKind.idle };");
const recordedFailure = workerPin("after", startingMapWorker, "L145-L153", "A recorded failure also returns processed",
  "} catch {\n  this.deps.jobs.recordFailure({\n    lease,\n    outcome: {\n      message: 'analysis-unavailable',\n      retryAt: Math.max(input.now, Date.now()) + 30_000,\n    },\n  });\n  return { kind: WorkerRunKind.processed };");
const afterDispatch = source(processed, mergeCall, idle);
const workerNodes = [
  { id: "github", name: "GitHub repository", role: "Source and merge history", element: "System",
    identity: { family: "semantic", icon: "application" }, column: 0, row: 0, ports: ["right"] },
  { id: "worker", name: "Analysis worker", role: "Runs due workspace jobs", element: "Container",
    identity: { family: "semantic", icon: "worker" }, column: 1, row: 0, ports: ["left", "bottom"] },
  { id: "sqlite", name: "SQLite workspace", role: "Jobs and map persistence", element: "Container",
    identity: { family: "technical", kind: "database" }, column: 1, row: 1, ports: ["top"] },
] as const satisfies readonly OverviewNode[];
const workerRelations = [
  { id: "repository-source", from: "github", to: "worker", route: "across", label: "Repository source", kind: "sync" },
  { id: "workspace-storage", from: "worker", to: "sqlite", route: "down", label: "Workspace data", kind: "data" },
] as const satisfies readonly OverviewRelationship[];
const workerExplore = {
  id: "open-job-dispatch", label: "Open job dispatch", kind: "explore", scope: "scenario", target: "dispatch",
} as const satisfies ContextAction;
const workerFollow = {
  id: "follow-idle-handoff", label: "Follow idle handoff", kind: "handoff",
} as const satisfies ContextAction;
const workerScopes = componentScopes(overview, workerNodes, scope(5, "worker", "Analysis worker"));

const workerBoundary = { input: "Due workspace jobs", output: "Worker result" } as const;
const workerDiagrams = {
  "worker-before": {
    ...workerBoundary,
    label: "Job dispatch flow",
    summary: "One invocation runs the starting-map worker and returns its result.",
    entry: { id: "start", symbol: { name: "Try starting-map work", kind: "Call", members: ["worker.runDueWork(…)"] } },
    paths: [{
      id: "direct", label: "Returns result",
      step: { id: "result", symbol: { name: "Return worker result", kind: "Symbol", members: ["return await worker.runDueWork(…)"] } },
    }],
  },
  "worker-after": {
    ...workerBoundary,
    label: "Job dispatch flow",
    summary: "Starting-map work gets first chance. Merge analysis runs when that worker returns idle.",
    entry: { id: "start", symbol: { name: "Try starting-map work", kind: "Call", members: ["worker.runDueWork(run)"] } },
    paths: [{
      id: "processed", label: "Processed",
      step: { id: "result", symbol: { name: "Return worker result", kind: "Symbol", members: ["return initial"] } },
    }, {
      id: "idle", label: "Idle",
      step: { id: "merge-worker", change: "added", symbol: { name: "Run merge analysis", kind: "Call", members: ["merges.runDueWork(run)"] } },
    }],
  },
} satisfies Record<string, ScenarioDiagram>;

function workerRevision(side: RevisionSide) {
  const after = side === "after";
  const commit = workerRevisions[side];
  const dispatch = after ? afterDispatch : beforeDispatch;
  const github = after
    ? source(workerPin(side, runtime, "L54-L56", "Repository and history readers",
      "const githubOptions = { accessToken: () => installationToken.get(signal) };\nconst repository = new GitHubRepositoryReader(githubOptions);\nconst history = new GitHubIntegrationHistory(githubOptions);"))
    : source(workerPin(side, runtime, "L45-L47", "Repository reader",
      "const repository = new GitHubRepositoryReader({\n  accessToken: () => installationToken.get(signal),\n});"));
  const storage = source(workerPin(side, runtime, after ? "L42" : "L33", "The worker opens the workspace database",
    "const database = SqliteDatabase.open(resolve(process.cwd(), environment.DATABASE_PATH));"));
  const summary = workerDiagrams[after ? "worker-after" : "worker-before"].summary;
  return {
    commit,
    details: {
      summary,
      related: [workerExplore],
      evidence: dispatch,
    },
    map: map(commit, workerRelations, {
      worker: { ...observation("Analysis worker", summary, dispatch), role: "Workspace job runner", related: [workerExplore, workerFollow] },
      github: observation("GitHub repository", after ? "Supplies repository contents and integration history." : "Supplies repository contents.", github),
      sqlite: observation("SQLite workspace", "The worker opens the configured workspace database.", storage),
      "repository-source": observation("Repository source", "The runtime creates a GitHub repository reader for analysis.", github),
      "workspace-storage": observation("Workspace data", "The worker opens the configured SQLite database at the start of an invocation.", storage),
      dispatch: { ...observation("Job dispatch", summary, dispatch), related: [workerFollow] },
      start: observation("Starting-map work", "The runtime calls the starting-map worker first.", dispatch),
      result: after
        ? observation("Return worker result", "A processed result returns early, including when the worker records a starting-map failure.", source(processed, recordedFailure))
        : observation("Return worker result", "The invocation returns the starting-map worker’s result directly.", beforeDispatch),
      ...(after ? {
        processed: observation("Processed path", "The invocation takes the early return. A recorded job failure can also return processed.", source(processed, recordedFailure)),
        idle: { ...observation("Idle path", "When the starting-map worker leases no job, it reports idle and dispatch proceeds to merge analysis.", afterDispatch), related: [workerFollow] },
        "merge-worker": { ...observation("Merge analysis", "After the idle result, the runtime invokes the merge worker.", source(mergeCall, processed, idle)), change: "added" as const },
      } : {
        direct: observation("Direct return", "The result of starting-map work is the result of the invocation.", beforeDispatch),
      }),
    }, `worker-${side}`, "dispatch", workerScopes),
  };
}

const workerMerge = {
  id: 5,
  title: "Review source-backed changes after merge",
  date: "Nov 29, 2026",
  revisions: { before: workerRevision("before"), after: workerRevision("after") },
  intent: { kind: "missing" },
  deployment: { kind: "unconfirmed" },
} satisfies WorkspacePresentation["initial"]["merges"][number];

export const workerWalkthrough: SourceWalkthrough = {
  diagrams: workerDiagrams,
  handoff: {
    mergeId: workerMerge.id,
    title: "Idle dispatch handoff",
    revisions: {
      before: {
        summary: "The invocation returns the starting-map result directly. The merge worker enters the path in the later revision.",
        selected: "dispatch",
        steps: [
          handoffStep("starting-worker", "component", observation("Starting-map worker", "Runs the starting-map work for this invocation.", beforeDispatch)),
          handoffStep("dispatch", "connection", observation("Returns result directly", "The caller returns the starting-map worker's result.", beforeDispatch)),
          handoffStep("result", "outcome", observation("Worker result", "The starting-map result becomes the invocation result.", beforeDispatch)),
        ],
      },
      after: {
        summary: "An idle result hands the invocation to merge analysis. A processed result returns immediately.",
        selected: "dispatch",
        steps: [
          handoffStep("starting-worker", "component", observation("Starting-map worker", "The worker returns idle when it leases no starting-map job.", source(idle)), "Tries due starting-map work"),
          handoffStep("dispatch", "connection", observation("Idle result", "The processed guard returns early. An idle result proceeds to the merge worker.", source(idle, processed, mergeCall))),
          handoffStep("merge-worker", "component", observation("Merge analysis worker", "Receives the current workspace job-run context after idle.", source(mergeCall)), "Runs due merge work"),
        ],
      },
    },
  },
  workspace: {
    repository: workerRepository,
    branch: "main",
    overviewScope: overview.id,
    nodes: workerNodes,
    scopes: workerScopes,
    initial: { map: workerMerge.revisions.after.map, merges: [workerMerge] },
  },
};

const flask = flaskReview();
const flaskExplore = {
  id: "open-response-construction", label: "Open response construction", kind: "explore", scope: "scenario", target: "dispatch",
} as const satisfies ContextAction;
const flaskFollow = {
  id: "follow-provider-handoff", label: "Follow provider handoff", kind: "handoff",
} as const satisfies ContextAction;
const flaskNodes = [
  { id: "app-code", name: "Application code", role: "Supplies response data", element: "Component",
    identity: { family: "semantic", icon: "application" }, column: 0, row: 0, ports: ["right"] },
  { id: "json-responses", name: "JSON responses", role: "Builds an HTTP response", element: "Component",
    identity: { family: "semantic", icon: "api" }, column: 1, row: 0, ports: ["left", "bottom"] },
  { id: "http-response", name: "HTTP response", role: "JSON body and content type", element: "Component",
    identity: { family: "technical", kind: "api" }, column: 1, row: 1, ports: ["top"] },
] as const satisfies readonly OverviewNode[];
const flaskRelations = [
  { id: "response-data", from: "app-code", to: "json-responses", route: "across", label: "Response data", kind: "sync" },
  { id: "response-result", from: "json-responses", to: "http-response", route: "down", label: "Returns response", kind: "data" },
] as const satisfies readonly OverviewRelationship[];
const flaskScopes = componentScopes(overview, flaskNodes, scope(flask.merge.id, "json-responses", "JSON responses"));

function flaskRevision(side: RevisionSide) {
  const revision = flask.revisions[side];
  const entry = revision.items.find(item => item.id === "jsonify");
  const owner = revision.items.find(item => item.id === "owner");
  const dispatch = revision.items.find(item => item.id === "dispatch");
  if (entry?.kind !== "symbol" || owner?.kind !== "symbol" || !dispatch) {
    throw new Error("The Flask reference must include jsonify, its dispatch and the response owner.");
  }

  const observations = Object.fromEntries(revision.items.map(({ id, observation: value }) => [
    id, {
      ...value,
      evidence: value.evidence?.kind === "available" ? { ...value.evidence, expanded: false } : value.evidence,
      ...(id === "dispatch" || id === "owner" ? { related: [flaskFollow, ...(revision.change.related ?? [])] } : {}),
    } satisfies ObservationPresentation,
  ]));
  const inputPath = "src/flask/json/__init__.py";
  const inputRange = side === "before" ? "L253-L261" : "L309-L313";
  const inputEvidence = source({
    path: inputPath,
    range: inputRange,
    href: flaskSourceUrl(side, { path: inputPath, range: inputRange }),
    label: "jsonify() input contract",
    code: side === "before"
      ? 'from flask import jsonify\n\n@app.route("/users/me")\ndef get_current_user():\n    return jsonify(\n        username=g.user.username,\n        email=g.user.email,\n        id=g.user.id,\n    )'
      : 'def jsonify(*args: t.Any, **kwargs: t.Any) -> Response:\n    """Serialize the given arguments as JSON, and return a\n    :class:`~flask.Response` object with the ``application/json``\n    mimetype. A dict or list returned from a view will be converted to a\n    JSON response automatically without needing to call this.',
  });
  const flow = `flask-${side}`;
  const diagram: ScenarioDiagram = {
    label: "JSON response construction flow",
    input: "Values passed to jsonify()",
    output: "JSON HTTP response",
    summary: revision.mapSummary,
    entry: { id: entry.id, symbol: entry.symbol },
    paths: [{
      id: dispatch.id, label: dispatch.observation.title,
      step: { id: owner.id, symbol: owner.symbol, change: owner.observation.change },
    }],
  };
  return {
    flow,
    diagram,
    handoff: {
      summary: revision.mapSummary,
      selected: "dispatch",
      steps: [
        handoffStep("jsonify", "component", entry.observation, "Accepts the response data"),
        handoffStep("dispatch", "connection", dispatch.observation),
        handoffStep("owner", "component", owner.observation, side === "after" ? "Provider configured on the app" : "Constructs the response"),
      ],
    } satisfies HandoffPresentation["revisions"][RevisionSide],
    commit: revision.commit,
    details: { ...revision.change, related: [flaskExplore, ...(revision.change.related ?? [])] },
    map: map(revision.commit, flaskRelations, {
      ...observations,
      "app-code": observation("Application code", "Calls jsonify() with the data to serialize.", inputEvidence),
      "json-responses": { title: "JSON responses", description: revision.mapSummary, role: "Response construction", confidence: "supported", related: [flaskExplore, flaskFollow] },
      "http-response": { ...owner.observation, title: "HTTP response", description: "jsonify() returns the response for the supplied data." },
      "response-data": observation("Response data", "jsonify() accepts values through its positional or keyword arguments.", inputEvidence),
      "response-result": { ...owner.observation, title: "Returns response" },
    }, flow, "dispatch", flaskScopes),
  };
}

const flaskBefore = flaskRevision("before");
const flaskAfter = flaskRevision("after");
export const flaskWalkthrough: SourceWalkthrough = {
  diagrams: { [flaskBefore.flow]: flaskBefore.diagram, [flaskAfter.flow]: flaskAfter.diagram },
  handoff: {
    mergeId: flask.merge.id,
    title: "JSON provider handoff",
    revisions: { before: flaskBefore.handoff, after: flaskAfter.handoff },
  },
  workspace: {
    repository: flask.repository,
    branch: flask.branch,
    overviewScope: overview.id,
    nodes: flaskNodes,
    scopes: flaskScopes,
    initial: {
      map: flaskAfter.map,
      merges: [{ ...flask.merge, date: "Jul 13, 2022", revisions: { before: flaskBefore, after: flaskAfter } }],
    },
    public: true,
  },
};
