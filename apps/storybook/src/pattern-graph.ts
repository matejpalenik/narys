import type {
  ExpandableFlow,
  ExpandableLayout,
  ExpandableState,
} from '@narys/ui/legacy/workspace/repository-canvas/expandable-flow';
import type { FlowTransition } from './posthog-purge-review';
import type { SourceExcerpt } from './presentation';
import { layoutSystemMap } from '@narys/ui/legacy/workspace/repository-canvas/runtime-boundary-layout';
import type { InlineSourceNavigation } from '@narys/ui/legacy/workspace/repository-canvas/source-navigation';
import {
  drawRelationships,
  type WorkflowRelationship,
} from '@narys/ui/legacy/workspace/repository-canvas/workflow-relationships';

const nodeKinds = {
  component: ['subflow', 'Component'],
  workflow: ['subflow', 'Workflow'],
  step: ['action', 'Step'],
  decision: ['decision', 'Decision'],
  outcome: ['return', 'Outcome'],
  failure: ['throw', 'Failure'],
  transaction: ['database', 'Transaction'],
  migration: ['migration', 'Migration'],
  dataStore: ['database', 'Data store'],
  schema: ['schema', 'Schema'],
  table: ['table', 'Table'],
  contract: ['action', 'Contract'],
} as const satisfies Record<string, readonly [ExpandableState['kind'], string]>;

const relationLabels = {
  calls: ['Calls', 'Called by'],
  schedules: ['Schedules', 'Scheduled by'],
  implements: ['Implements', 'Implemented by'],
  writes: ['Writes', 'Written by'],
  creates: ['Creates', 'Created by'],
  renders: ['Renders', 'Rendered by'],
  uses: ['Uses', 'Used by'],
  reads: ['Reads', 'Read by'],
  verifies: ['Verifies', 'Verified by'],
  alters: ['Alters', 'Altered by'],
  leases: ['Leases from', 'Supplies a lease to'],
} as const;

export interface PatternNode extends Pick<
  ExpandableState,
  'id' | 'title' | 'detail' | 'sources' | 'row' | 'column'
> {
  readonly type: keyof typeof nodeKinds;
  readonly exit?: string;
  readonly kindLabel?: string;
}

export interface PatternRelationship {
  readonly type: 'contains' | 'next' | keyof typeof relationLabels;
  readonly from: string;
  readonly to: string;
  readonly sources: PatternNode['sources'];
  readonly condition?: string;
  readonly route?: FlowTransition['route'];
}

export interface PatternFragment {
  readonly nodes: readonly PatternNode[];
  readonly relationships: readonly PatternRelationship[];
}

class PatternCanvas {
  private constructor() {}

  public static composePattern(
    this: void,
    ...fragments: readonly PatternFragment[]
  ): PatternFragment {
    const nodes = new Map<string, PatternNode>();
    const relationships = new Map<string, PatternRelationship>();
    for (const fragment of fragments) {
      for (const node of fragment.nodes) {
        const current = nodes.get(node.id);
        if (current && PatternCanvas.#nodeKey(current) !== PatternCanvas.#nodeKey(node))
          throw new Error(`Conflicting pattern node ${node.id}`);
        if (!current) nodes.set(node.id, node);
      }
      for (const relation of fragment.relationships) {
        const id = JSON.stringify([relation.from, relation.type, relation.to, relation.condition]);
        const current = relationships.get(id);
        if (
          current &&
          JSON.stringify(PatternCanvas.#evidenceKey(current.sources)) !==
            JSON.stringify(PatternCanvas.#evidenceKey(relation.sources))
        ) {
          throw new Error(`Conflicting pattern relationship ${id}`);
        }
        if (!current) relationships.set(id, relation);
      }
    }
    return { nodes: [...nodes.values()], relationships: [...relationships.values()] };
  }

  public static patternCanvas(
    this: void,
    graph: PatternFragment,
    repository: string,
    revision: string,
  ) {
    const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
    if (nodes.size !== graph.nodes.length)
      throw new Error('Compose the graph before projecting duplicate nodes.');
    const parents = new Map<string, string>();
    const children = new Map<string, PatternNode[]>();
    const next: PatternRelationship[] = [];
    const references: WorkflowRelationship[] = [];
    const referenceCounts = new Map<string, number>();
    const links = new Map<string, { target: string; label: string }[]>();
    const relationshipSources = new Map<string, SourceExcerpt[]>();
    const pinnedRoot = `https://github.com/${repository}/blob/${revision}/`;
    for (const { sources } of [...graph.nodes, ...graph.relationships]) {
      if (sources.some((source) => !source.href?.startsWith(pinnedRoot)))
        throw new Error(`Expected evidence pinned to ${repository} ${revision}`);
    }
    for (const edge of graph.relationships) {
      const from = nodes.get(edge.from);
      const to = nodes.get(edge.to);
      if (!from || !to) throw new Error(`Missing pattern endpoint ${edge.from} → ${edge.to}`);
      if (edge.type === 'contains') {
        if (parents.has(to.id)) throw new Error(`Multiple containers for ${to.id}`);
        parents.set(to.id, from.id);
        children.set(from.id, [...(children.get(from.id) ?? []), to]);
        continue;
      }
      if (edge.type === 'next') {
        next.push(edge);
        continue;
      }
      const [label, reverse] = relationLabels[edge.type];
      references.push({
        id: `${edge.type}/${from.id}/${to.id}`,
        from: from.id,
        to: to.id,
        open: to.id,
        label,
        destination: to.title,
      });
      referenceCounts.set(from.id, (referenceCounts.get(from.id) ?? 0) + 1);
      links.set(from.id, [
        ...(links.get(from.id) ?? []),
        { target: to.id, label: `${label} ${to.title}` },
      ]);
      links.set(to.id, [
        ...(links.get(to.id) ?? []),
        { target: from.id, label: `${reverse} ${from.title}` },
      ]);
      const description = `${label} ${to.title}${edge.condition ? ` · ${edge.condition}` : ''}`;
      for (const id of [from.id, to.id]) {
        relationshipSources.set(id, [
          ...(relationshipSources.get(id) ?? []),
          ...edge.sources.map((source) => ({ ...source, label: description })),
        ]);
      }
    }
    for (const edge of next) {
      if (!parents.has(edge.from) || parents.get(edge.from) !== parents.get(edge.to))
        throw new Error(`Control flow needs one containing workflow: ${edge.from} → ${edge.to}`);
    }

    const statesById = new Map<string, ExpandableState>();
    const fileIds = new Map<string, string>();
    const search: InlineSourceNavigation['search'][number][] = [];
    const build = (node: PatternNode, owner?: PatternNode): ExpandableState => {
      const [kind, defaultLabel] = nodeKinds[node.type];
      const kindLabel = node.kindLabel ?? defaultLabel;
      const [first, ...rest] = node.sources;
      const evidence = [
        ...new Map(
          [...rest, ...(relationshipSources.get(node.id) ?? [])]
            .filter((source) => source.href !== first.href)
            .map((source) => [source.href, source]),
        ).values(),
      ];
      const state: ExpandableState = {
        id: node.id,
        title: node.title,
        detail: node.detail,
        kind,
        kindLabel,
        sources: [first, ...evidence],
        row: node.row,
        column: node.column,
      };
      const nested = children.get(node.id);
      const transitions = next
        .filter((edge) => parents.get(edge.from) === node.id)
        .map((edge) => ({
          from: edge.from,
          to: edge.to,
          label: edge.condition,
          route: edge.route,
        }));
      const expanded: ExpandableState = nested
        ? {
            ...state,
            body: {
              states: nested.map((child) => build(child, node)),
              transitions,
              exit: node.exit ?? node.id,
              entryEdge: transitions.length > 0,
            },
            region: {
              kind:
                node.type === 'transaction'
                  ? 'transaction'
                  : node.type === 'dataStore'
                    ? 'runtime'
                    : 'subflow',
              label: kindLabel,
            },
          }
        : state;
      statesById.set(node.id, expanded);
      for (const { path } of expanded.sources) if (!fileIds.has(path)) fileIds.set(path, node.id);
      search.push({
        id: node.id,
        title: node.title,
        detail: `${kindLabel} · ${owner?.title ?? repository}`,
      });
      return expanded;
    };
    const states = graph.nodes.filter((node) => !parents.has(node.id)).map((node) => build(node));
    if (!states.length || statesById.size !== nodes.size)
      throw new Error('Pattern containment must be acyclic.');
    const flow: ExpandableFlow = { states, transitions: [], exit: states[0].id };
    const navigation: InlineSourceNavigation = {
      fileIds,
      fileTarget: 'component',
      searchLabel: 'Find a node on this canvas',
      search,
      links,
      pathTo: (id) => {
        const path: ExpandableState[] = [];
        for (let current: string | undefined = id; current; current = parents.get(current)) {
          const state = statesById.get(current);
          if (state) path.unshift(state);
        }
        return path;
      },
    };
    const canvasLayout = (
      flow: ExpandableFlow,
      expanded: ReadonlySet<string>,
      title: string,
      stableGroupWidths = false,
    ): ExpandableLayout => {
      const layout = layoutSystemMap(flow, expanded, title, stableGroupWidths);
      const visible = new Set(layout.diagram.states.map((state) => state.id));
      const projected = new Map<string, WorkflowRelationship>();
      for (const reference of references) {
        const from = navigation
          .pathTo(reference.from)
          .filter((node) => visible.has(node.id))
          .at(-1)?.id;
        const to = navigation
          .pathTo(reference.to)
          .filter((node) => visible.has(node.id))
          .at(-1)?.id;
        if (from && to && from !== to) {
          const key = JSON.stringify([from, to]);
          const current = projected.get(key);
          projected.set(key, {
            ...reference,
            from,
            to,
            label:
              current && current.label !== reference.label
                ? [...new Set([...current.label.split(' / '), reference.label])].join(' / ')
                : reference.label,
          });
        }
      }
      return {
        ...layout,
        diagram: drawRelationships(layout.diagram, [...projected.values()], navigation),
      };
    };
    return {
      workflow: () => flow,
      canvasLayout,
      sourceNavigation: navigation,
      repositoryIndex: { sourceRoot: pinnedRoot, paths: [...fileIds.keys()].sort(), areas: {} },
      relationships: {
        mode: 'inline-toggle',
        items: references.filter((reference) => referenceCounts.get(reference.from) === 1),
      } as const,
    };
  }

  static #evidenceKey(sources: readonly SourceExcerpt[]): (string | undefined)[][] {
    return sources.map(({ href, code }) => [href, code]);
  }

  static #nodeKey(node: PatternNode): string {
    return JSON.stringify([
      node.type,
      node.kindLabel,
      node.title,
      node.detail,
      node.exit,
      PatternCanvas.#evidenceKey(node.sources),
    ]);
  }
}

export const composePattern = PatternCanvas.composePattern;
export const patternCanvas = PatternCanvas.patternCanvas;
