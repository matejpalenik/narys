import type { ExpandableFlow, ExpandableState } from "./expandable-flow";
import type { FlowTransition } from "./posthog-purge-review";
import type { InlineSourceNavigation, SourceSearchItem } from "./source-navigation";
import { ziplineAlgorithms } from "./zipline-algorithms";
import { ziplineRepositoryIndex, ziplineRepositoryMap } from "./zipline-repository-map";
import { ziplineSnapshot } from "./zipline-runtime-fixture";
import data from "./zipline-semantic-workflows.json";

type SourceLink = { readonly target: string; readonly label: string };

interface SemanticWorkflow {
  readonly owner: string;
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly caption: string;
  readonly attach?: string;
  readonly steps: readonly {
    readonly id: string;
    readonly kind: ExpandableState["kind"];
    readonly title: string;
    readonly detail: string;
    readonly row?: number;
    readonly column?: number;
    readonly excerpt: { readonly path: string; readonly range: string; readonly code: string };
    readonly links?: readonly (readonly [string, string])[];
  }[];
  readonly transitions: readonly {
    readonly origin: string;
    readonly target: string;
    readonly label?: string;
    readonly route?: FlowTransition["route"];
  }[];
}

interface Workflow {
  readonly owner: string;
  readonly attach?: string;
  readonly card: ExpandableState & { readonly body: ExpandableFlow };
}

const authored = data.workflows as readonly SemanticWorkflow[];

function createBoard() {
  if (data.revision !== ziplineSnapshot.revision) throw new Error("Zipline behavior evidence must use the pinned repository revision.");
  const links = new Map<string, readonly SourceLink[]>();
  const scopes: Record<string, { readonly title: string; readonly paths: readonly string[] }> = { ...ziplineRepositoryIndex.areas };
  const fileIds = new Map<string, string>();
  const search: SourceSearchItem[] = [];

  const workflows: Workflow[] = authored.map(workflow => {
    const idFor = (stepId: string) => `${workflow.id}/${stepId}`;
    const states = workflow.steps.map((step): ExpandableState => {
      const id = idFor(step.id);
      const { path, range, code } = step.excerpt;
      const href = ziplineRepositoryIndex.sourceRoot + path.split("/").map(encodeURIComponent).join("/") + "#" + range;
      if (step.links) links.set(id, step.links.map(([target, label]) => ({ target, label })));
      return {
        id, title: step.title, kind: step.kind, detail: step.detail, row: step.row, column: step.column,
        sources: [{ path, range, code, href }],
      };
    });
    const transitions = workflow.transitions.map(edge => ({
      from: idFor(edge.origin), to: idFor(edge.target), label: edge.label, route: edge.route,
    }));
    return { owner: workflow.owner, attach: workflow.attach, card: {
      id: workflow.id, title: workflow.title, kind: "subflow", kindLabel: workflow.caption, detail: workflow.detail,
      sources: states[0].sources, body: { states, transitions, exit: states[states.length - 1].id },
      region: { kind: "subflow", label: workflow.caption },
    } };
  });

  for (const algorithm of ziplineAlgorithms) {
    workflows.unshift({ owner: algorithm.owner, card: {
      id: algorithm.id, title: algorithm.title, kind: "subflow",
      kindLabel: algorithm.id === "upload-algorithm" ? "Upload" : "Scheduled cleanup",
      detail: algorithm.scope, sources: algorithm.flow.states[0].sources, body: algorithm.flow,
      region: { kind: "subflow", label: "Workflow" },
    } });
  }

  links.set("put-bytes", [
    { target: "write-s3-object", label: "Write to S3 if configured" },
    { target: "write-local-file", label: "Write to local storage if configured" },
  ]);
  links.set("delete-expired-object", [
    { target: "delete-s3-object", label: "Delete from S3 if configured" },
    { target: "delete-local-file", label: "Delete from local storage if configured" },
  ]);
  for (const id of ["remove-failed-row", "purge-expired-rows"])
    links.set(id, [{ target: "remove-file-rows", label: "Remove file metadata" }]);

  const childFlows = new Map(workflows.filter(workflow => workflow.attach).map(workflow => [workflow.attach, workflow.card]));
  function addNestedFlows(workflow: Workflow): ExpandableState {
    return {
      ...workflow.card,
      body: { ...workflow.card.body, states: workflow.card.body.states.map(step => {
        const detail = childFlows.get(step.id);
        if (!detail) return step;
        search.push({ id: step.id, title: detail.title, detail: workflow.card.title });
        return { ...step, body: detail.body, region: detail.region };
      }) },
    };
  }

  function addWorkflows(area: ExpandableState): ExpandableState {
    const children = area.body?.states ?? [];
    const childPaths = new Set(children.flatMap(child => scopes[child.id].paths));
    for (const filePath of scopes[area.id].paths)
      if (!childPaths.has(filePath)) fileIds.set(filePath, area.id);
    const childrenWithFlows = children.map(addWorkflows);
    const ownFlows = workflows.filter(workflow => workflow.owner === area.id && !workflow.attach).map(addNestedFlows);
    return {
      ...area, region: area.region ?? { kind: "runtime", label: area.title },
      body: {
        states: [...childrenWithFlows, ...ownFlows], transitions: area.body?.transitions ?? [],
        exit: area.id, entryEdge: false,
      },
    };
  }

  const repository = ziplineRepositoryMap();
  const flow = { ...repository, states: repository.states.map(addWorkflows) };
  const paths = new Map<string, readonly ExpandableState[]>();

  function index(state: ExpandableState, ancestors: readonly ExpandableState[]) {
    if (paths.has(state.id)) throw new Error("Duplicate Zipline behavior " + state.id);
    const path = [...ancestors, state];
    paths.set(state.id, path);
    search.push({ id: state.id, title: state.title, detail: ancestors.at(-1)?.title ?? "Zipline" });
    if (!scopes[state.id]) {
      const detailPaths = state.body?.states.flatMap(child => child.sources.map(source => source.path)) ?? [];
      scopes[state.id] = { title: state.title, paths: [...new Set([...state.sources.map(source => source.path), ...detailPaths])] };
    }
    for (const child of state.body?.states ?? []) index(child, path);
  }

  for (const state of flow.states) index(state, []);
  for (const list of links.values())
    for (const link of list)
      if (!paths.has(link.target)) throw new Error("Missing Zipline behavior " + link.target);

  const navigation: InlineSourceNavigation = {
    fileIds, links, search, fileTarget: "component",
    searchLabel: "Find a workflow or component",
    pathTo: id => paths.get(id) ?? [],
  };

  return { flow, navigation, repositoryIndex: { ...ziplineRepositoryIndex, areas: scopes } };
}

export const ziplineSemanticBoard = createBoard();
