import type { WorkspaceMapView } from '../../view-contract';
import type { CanvasInspection } from '../canvas-inspection';
import type { ExpandableFlow, ExpandableState } from './expandable-flow';
import type { FlowTransition } from './flow-diagram';
import type { InlineSourceNavigation } from './source-navigation';
import type { WorkflowRelationship } from './workflow-relationships';

type Element = NonNullable<WorkspaceMapView['elements']>[number];
type Relationship = NonNullable<WorkspaceMapView['relationships']>[number];
type DisplayKind = NonNullable<Element['presentation']>['kind'];

const presentation = {
  'client-app': { column: 0, kind: 'subflow', label: 'Browser' },
  'http-server': { column: 1, kind: 'subflow', label: 'Web server' },
  worker: { column: 1, kind: 'subflow', label: 'Background process' },
  database: { column: 2, kind: 'database', label: 'Relational database' },
  'external-system': { column: 2, kind: 'subflow', label: 'External integration' },
  'shared-module': { column: 1, kind: 'action', label: 'Shared module' },
  'http-operation': { column: 1, kind: 'subflow', label: 'HTTP operation' },
  'http-response': { column: 1, kind: 'return', label: 'HTTP response' },
  'work-item': { column: 1, kind: 'call', label: 'Background operation' },
  workflow: { column: 1, kind: 'subflow', label: 'Workflow' },
  'server-entry': { column: 1, kind: 'entry', label: 'Server entry' },
  'authorization-gate': { column: 1, kind: 'decision', label: 'Authorization gate' },
  'workflow-step': { column: 1, kind: 'action', label: 'Workflow step' },
  'worker-invocation': { column: 1, kind: 'call', label: 'Worker invocation' },
  transaction: { column: 2, kind: 'database', label: 'Transaction scope' },
  'table-group': { column: 2, kind: 'schema', label: 'Table group' },
  table: { column: 2, kind: 'table', label: 'Table' },
  column: { column: 2, kind: 'action', label: 'Column' },
  constraint: { column: 2, kind: 'action', label: 'Constraint' },
  index: { column: 2, kind: 'action', label: 'Index' },
  'migration-runner': { column: 2, kind: 'migration', label: 'Migration runner' },
  migration: { column: 2, kind: 'migration', label: 'Migration' },
  'integration-operation': { column: 2, kind: 'call', label: 'Integration operation' },
} as const satisfies Record<
  DisplayKind,
  { column: number; kind: ExpandableState['kind']; label: string }
>;

/** Projects authorized, paged publication data onto the Full Repository presentation model. */
export function publicationGraph(root: string, pages: Iterable<WorkspaceMapView>, flat: boolean) {
  const elements = new Map<string, Element>();
  const edges = new Map<string, Relationship>();
  for (const page of pages) {
    for (const element of page.elements ?? []) elements.set(element.id, element);
    for (const edge of page.relationships ?? []) edges.set(edge.id, edge);
  }
  const scopes = new Map<string, Element[]>();
  const transitions = new Map<string, FlowTransition[]>();
  const laidOutEdges = new Set<string>();
  const paths = new Map<string, readonly ExpandableState[]>();
  const inspections = new Map<string, CanvasInspection>();
  for (const element of elements.values()) {
    const scope = flat ? root : element.scopeId;
    const siblings = scopes.get(scope);
    if (siblings) siblings.push(element);
    else scopes.set(scope, [element]);
    inspections.set(element.id, {
      id: element.id,
      claimId: element.evidenceClaimId,
      scopeId: element.expandableScopeId ?? element.scopeId,
      label: element.name,
    });
  }
  for (const edge of edges.values()) {
    if (edge.presentation?.kind !== 'flow-step') continue;
    const source = elements.get(edge.sourceElementId);
    const target = elements.get(edge.targetElementId);
    if (!source || !target || source.scopeId !== target.scopeId) continue;
    const scope = flat ? root : source.scopeId;
    const siblings = transitions.get(scope) ?? [];
    siblings.push({
      from: source.id,
      to: target.id,
      label: edge.presentation.condition,
      route: edge.presentation.route,
    });
    transitions.set(scope, siblings);
    laidOutEdges.add(edge.id);
  }
  const visited = new Set<string>();
  function build(scope: string, topLevel = false): ExpandableFlow {
    const states: ExpandableState[] = [];
    for (const element of scopes.get(scope) ?? []) {
      if (visited.has(element.id)) continue;
      visited.add(element.id);
      const item = element.presentation && presentation[element.presentation.kind];
      const childScope = flat ? undefined : element.expandableScopeId;
      const kind = item?.kind ?? (element.kind === 'call' ? 'call' : 'action');
      const kindLabel =
        element.presentation?.technology ?? item?.label ?? element.kind ?? 'Component';
      states.push({
        id: element.id,
        title: element.name,
        detail: '',
        sources: [],
        kind,
        kindLabel,
        ...(topLevel && { column: item?.column ?? 1 }),
        ...(childScope && {
          body: build(childScope),
          region: {
            kind:
              element.presentation?.kind === 'transaction'
                ? 'transaction'
                : kind === 'database'
                  ? 'runtime'
                  : 'subflow',
            label: kindLabel,
          },
        }),
      });
    }
    return { states, transitions: transitions.get(scope) ?? [], exit: scope, entryEdge: false };
  }
  const flow = build(root, true);
  function index(
    states: readonly ExpandableState[],
    ancestors: readonly ExpandableState[] = [],
  ): void {
    for (const state of states) {
      const path = [...ancestors, state];
      paths.set(state.id, path);
      if (state.body) index(state.body.states, path);
    }
  }
  index(flow.states);

  const references: WorkflowRelationship[] = [];
  const links = new Map<string, { target: string; label: string }[]>();
  for (const edge of edges.values()) {
    if (laidOutEdges.has(edge.id)) continue;
    const from = edge.endpointPaths
      ? edge.sourceElementId
      : (elements.get(edge.sourceElementId)?.id ?? edge.sourceGroupElementId);
    const to = edge.endpointPaths
      ? edge.targetElementId
      : (elements.get(edge.targetElementId)?.id ?? edge.targetGroupElementId);
    if (!from || !to || from === to) continue;
    const target =
      elements.get(to) ??
      edge.endpointPaths?.targetPath
        .map(({ elementId }) => elements.get(elementId))
        .findLast(Boolean) ??
      (edge.targetGroupElementId ? elements.get(edge.targetGroupElementId) : undefined);
    if (!target) continue;
    const destination = elements.get(to)?.name ?? edge.endpointPaths?.targetName ?? target.name;
    const label = `${edge.kind} ${destination}`;
    references.push({
      id: edge.id,
      from,
      to,
      open: to,
      label: edge.kind,
      destination,
      fromGroup: edge.sourceGroupElementId,
      toGroup: edge.targetGroupElementId,
      endpointPaths: edge.endpointPaths,
      presentation: edge.presentation,
      action: `Inspect ${edge.kind.toLowerCase()} from ${elements.get(from)?.name} to ${target.name}`,
    });
    inspections.set(edge.id, {
      id: edge.id,
      claimId: edge.evidenceClaimId,
      scopeId: edge.evidenceScopeId ?? edge.scopeId,
      label,
    });
    if (paths.has(to) && (!edge.presentation || edge.presentation.kind === 'dependency')) {
      const related = links.get(from);
      const link = { target: to, label };
      if (related) related.push(link);
      else links.set(from, [link]);
    }
  }
  const navigation: InlineSourceNavigation = {
    fileIds: new Map(),
    fileTarget: 'component',
    links,
    search: [...paths.values()].flatMap((path) => {
      const state = path.at(-1);
      return state ? [{ id: state.id, title: state.title, detail: state.kindLabel ?? '' }] : [];
    }),
    searchLabel: 'Find a node on this canvas',
    pathTo: (id) => paths.get(id) ?? [],
  };
  return { flow, navigation, references, inspections, elements };
}
