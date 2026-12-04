'use client';

import {
  Background,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useNodesInitialized,
  useReactFlow,
  type Node,
  type NodeProps,
  type XYPosition,
} from '@xyflow/react';
import {
  Braces,
  ChevronDown,
  ChevronRight,
  Database,
  Globe,
  GripVertical,
  Network,
  Server,
  Workflow,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../../ui/primitives/button';
import type { WorkspaceMapView } from '../view-contract';
import { ObservedEdge, WorkspaceCanvasControls, type SourceEdge } from './canvas';
import type { InspectClaim } from './canvas-inspection';

type Element = NonNullable<WorkspaceMapView['elements']>[number];

/** Indexes loaded component pages for both the canvas and the Code map. */
export function groupRepositoryElements(elements: Iterable<Element>): Map<string, Element[]> {
  const grouped = new Map<string, Element[]>();
  for (const element of elements) {
    const siblings = grouped.get(element.scopeId);
    if (siblings) siblings.push(element);
    else grouped.set(element.scopeId, [element]);
  }
  return grouped;
}

type ComponentNode = Node<
  {
    readonly element: Element;
    readonly origin: XYPosition;
    readonly expanded: boolean;
    readonly selected: boolean;
    readonly focused: boolean;
    readonly onFocus: (id: string) => void;
    readonly onToggle: (scopeId: string) => void;
    readonly onInspect: InspectClaim;
  },
  'component'
>;

/** Reuses the workspace graph controls while keeping disclosure and inspection separate. */
export interface RepositoryArchitectureCanvasProps {
  readonly root: string;
  readonly pages: readonly WorkspaceMapView[];
  readonly expandedIds: ReadonlySet<string>;
  readonly selectedId: string | null;
  readonly focusedId: string | null;
  readonly locate: { readonly elementId: string } | null;
  readonly overview: number;
  readonly onFocus: (elementId: string | null) => void;
  readonly onToggle: (scopeId: string) => void;
  readonly onInspect: InspectClaim;
}

const cardTypes = {
  'client-app': { label: 'Browser', icon: Globe, column: 0 },
  'http-server': { label: 'Web server', icon: Server, column: 1 },
  worker: { label: 'Background process', icon: Workflow, column: 1 },
  database: { label: 'Relational database', icon: Database, column: 2 },
  'external-system': { label: 'External integration', icon: Network, column: 2 },
  'shared-module': { label: 'Shared module', icon: Braces, column: 2 },
  'http-operation': { label: 'HTTP operation', icon: Server, column: 1 },
  'work-item': { label: 'Background operation', icon: Workflow, column: 1 },
} satisfies Record<
  NonNullable<Element['presentation']>['kind'],
  { label: string; icon: typeof Braces; column: number }
>;

function ComponentCard({ data }: NodeProps<ComponentNode>) {
  const { element, expanded, focused, selected, onFocus, onToggle, onInspect } = data;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const child = element.expandableScopeId;
  const presentation = element.presentation && cardTypes[element.presentation.kind];
  const Icon = presentation?.icon ?? (child ? Network : Braces);
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="repository-component-node" data-selected={focused || selected}>
        <span className="repository-component-drag" aria-hidden="true">
          <GripVertical size={12} />
        </span>
        <Button
          type="button"
          variant="ghost"
          className="repository-component-body nodrag nopan"
          aria-label={`Focus ${element.name}`}
          aria-pressed={focused}
          onClick={() => onFocus(element.id)}
        >
          <small>
            {element.presentation?.technology ?? presentation?.label ?? element.kind ?? 'Component'}
          </small>
          <strong>{element.name}</strong>
        </Button>
        {child && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${element.name}`}
            aria-expanded={expanded}
            className="nodrag nopan"
            onClick={() => onToggle(child)}
          >
            <Chevron aria-hidden="true" />
          </Button>
        )}
        {element.evidenceClaimId && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="repository-component-inspect nodrag nopan"
            aria-label={`Inspect ${element.name}`}
            aria-pressed={selected}
            onClick={(event) =>
              onInspect(
                {
                  id: element.id,
                  claimId: element.evidenceClaimId,
                  scopeId: child ?? element.scopeId,
                  label: element.name,
                },
                event.currentTarget,
              )
            }
          >
            <Icon aria-hidden="true" />
          </Button>
        )}
      </div>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </>
  );
}

const nodeTypes = { component: ComponentCard };
const edgeTypes = { observed: ObservedEdge };
const cardWidth = 256;
const rowHeight = 84;
const groupInset = 20;
const columnGap = 144;

function FitControls({
  overview,
  locate,
}: Pick<RepositoryArchitectureCanvasProps, 'overview' | 'locate'>) {
  const flow = useReactFlow();
  const initialized = useNodesInitialized();
  const applied = useRef<number | null>(null);
  const located = useRef<typeof locate>(null);
  useEffect(() => {
    if (!initialized || applied.current === overview) return;
    applied.current = overview;
    void flow.fitView({ padding: 0.16, maxZoom: 1 });
  }, [flow, initialized, overview]);
  useEffect(() => {
    if (!locate || located.current === locate || !initialized) return;
    const node = flow.getNode(locate.elementId);
    if (!node) return;
    located.current = locate;
    void flow.setCenter(node.position.x + cardWidth / 2, node.position.y + 26, {
      zoom: flow.getZoom(),
      duration: 180,
    });
  }, [flow, initialized, locate]);
  return (
    <WorkspaceCanvasControls
      onFit={() => {
        void flow.fitView({ padding: 0.2 });
      }}
    />
  );
}

/** Expands checked groups in one graph without recentering or changing the zoom. */
export function RepositoryArchitectureCanvas(props: RepositoryArchitectureCanvasProps) {
  const { root, pages, expandedIds, selectedId, focusedId, onFocus, onToggle, onInspect } = props;
  const [offsets, setOffsets] = useState<ReadonlyMap<string, XYPosition>>(() => new Map());
  const graph = useMemo(() => {
    const records = new Map(
      pages.flatMap((page) => page.elements ?? []).map((element) => [element.id, element]),
    );
    const byScope = groupRepositoryElements(records.values());
    const visible = new Set<string>();
    const nodes: Node[] = [];
    const relations = new Map(
      pages.flatMap((page) => page.relationships ?? []).map((relation) => [relation.id, relation]),
    );

    function place(element: Element, x: number, y: number): { width: number; height: number } {
      visible.add(element.id);
      const childScope = element.expandableScopeId;
      const expanded = childScope !== undefined && expandedIds.has(childScope);
      const offset = offsets.get(element.id);
      const position = { x: x + (offset?.x ?? 0), y: y + (offset?.y ?? 0) };
      nodes.push({
        id: element.id,
        position,
        type: 'component',
        width: cardWidth,
        dragHandle: '.repository-component-drag',
        data: {
          element,
          origin: { x, y },
          expanded,
          selected: selectedId === element.id,
          focused: focusedId === element.id,
          onFocus,
          onToggle,
          onInspect,
        },
      } satisfies ComponentNode);
      if (!expanded || !childScope) return { width: cardWidth, height: rowHeight };

      let nextY = position.y + rowHeight;
      let width = cardWidth;
      for (const child of byScope.get(childScope) ?? []) {
        if (visible.has(child.id)) continue;
        const bounds = place(child, position.x + groupInset, nextY);
        nextY += bounds.height;
        width = Math.max(width, bounds.width + groupInset);
      }
      nodes.push({
        id: `outline-${element.id}`,
        position: { x: position.x - 10, y: position.y - 10 },
        style: { width: width + 20, height: nextY - position.y - 2 },
        data: {},
        type: 'group',
        zIndex: -1,
        selectable: false,
        draggable: false,
        className: 'repository-component-outline',
      });
      return { width: width + groupInset, height: nextY - position.y + groupInset };
    }

    const rootElements = [...(byScope.get(root) ?? [])].sort((left, right) =>
      left.id.localeCompare(right.id),
    );
    const incoming = new Set<string>();
    const outgoing = new Set<string>();
    for (const relation of relations.values()) {
      const from = relation.sourceGroupElementId ?? relation.sourceElementId;
      const to = relation.targetGroupElementId ?? relation.targetElementId;
      if (from === to) continue;
      outgoing.add(from);
      incoming.add(to);
    }
    const columnFor = (element: Element) => {
      if (element.presentation) return cardTypes[element.presentation.kind].column;
      if (incoming.has(element.id) && !outgoing.has(element.id)) return 2;
      return outgoing.has(element.id) && !incoming.has(element.id) ? 0 : 1;
    };
    const columns = new Map<number, Element[]>();
    for (const element of rootElements) {
      const column = columnFor(element);
      const members = columns.get(column);
      if (members) members.push(element);
      else columns.set(column, [element]);
    }
    let x = 30;
    for (const column of [0, 1, 2]) {
      const roots = columns.get(column);
      if (!roots?.length) continue;
      let nextY = 38;
      let width = cardWidth;
      for (const element of roots) {
        if (visible.has(element.id)) continue;
        const bounds = place(element, x, nextY);
        nextY += bounds.height;
        width = Math.max(width, bounds.width);
      }
      x += width + columnGap;
    }
    const edges: SourceEdge[] = [];
    const activeFocus = focusedId && visible.has(focusedId) ? focusedId : null;
    const neighborhood = new Set(activeFocus ? [activeFocus] : []);
    const parallelEdges = new Map<string, number>();
    for (const relation of relations.values()) {
      const from = visible.has(relation.sourceElementId)
        ? relation.sourceElementId
        : relation.sourceGroupElementId;
      const to = visible.has(relation.targetElementId)
        ? relation.targetElementId
        : relation.targetGroupElementId;
      if (!from || !to || from === to || !visible.has(from) || !visible.has(to)) continue;
      const touchesFocus = [from, to].includes(activeFocus ?? '');
      if (touchesFocus) {
        neighborhood.add(from);
        neighborhood.add(to);
      }
      const dimmed = activeFocus !== null && !touchesFocus;
      const route = JSON.stringify([from, to].sort());
      const connection = parallelEdges.get(route) ?? 0;
      parallelEdges.set(route, connection + 1);
      edges.push({
        id: relation.id,
        source: from,
        target: to,
        type: 'observed',
        markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--accent)' },
        style: { stroke: 'var(--accent)', strokeDasharray: '4 3', opacity: dimmed ? 0.18 : 1 },
        data: {
          onInspect,
          active: selectedId === relation.id,
          label: relation.kind,
          dimmed,
          routeOffset: connection * 16,
          inspection: {
            id: relation.id,
            claimId: relation.evidenceClaimId,
            scopeId: relation.evidenceScopeId ?? relation.scopeId,
            label: `Inspect ${relation.kind.toLowerCase()} from ${records.get(from)?.name} to ${records.get(to)?.name}`,
          },
        },
      });
    }
    return {
      nodes:
        activeFocus === null
          ? nodes
          : nodes.map((node) =>
              node.type === 'component' && !neighborhood.has(node.id)
                ? { ...node, className: 'repository-component-dimmed' }
                : node,
            ),
      edges,
    };
  }, [root, pages, expandedIds, selectedId, focusedId, offsets, onFocus, onToggle, onInspect]);

  return (
    <div className="narys-map" aria-label="Repository relationships">
      <ReactFlow
        nodes={graph.nodes}
        edges={graph.edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultViewport={{ x: 65, y: 90, zoom: 1 }}
        onPaneClick={() => onFocus(null)}
        onNodeDrag={(_event, node) => {
          if (node.type !== 'component') return;
          const { origin } = (node as ComponentNode).data;
          setOffsets((previous) =>
            new Map(previous).set(node.id, {
              x: node.position.x - origin.x,
              y: node.position.y - origin.y,
            }),
          );
        }}
        nodesConnectable={false}
        elementsSelectable={false}
        minZoom={0.15}
      >
        <Background gap={24} size={1} />
        <FitControls overview={props.overview} locate={props.locate} />
      </ReactFlow>
    </div>
  );
}
