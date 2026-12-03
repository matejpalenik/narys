'use client';

import {
  Background,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useReactFlow,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { Braces, ChevronDown, ChevronRight } from 'lucide-react';
import { useMemo } from 'react';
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
    readonly expanded: boolean;
    readonly selected: boolean;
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
  readonly onToggle: (scopeId: string) => void;
  readonly onInspect: InspectClaim;
}

function ComponentCard({ data }: NodeProps<ComponentNode>) {
  const { element, expanded, selected, onToggle, onInspect } = data;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const child = element.expandableScopeId;
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="repository-component-node nodrag nopan" data-selected={selected}>
        <span>
          <small>{element.kind ?? 'Component'}</small>
          <strong>{element.name}</strong>
        </span>
        {child && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${element.name}`}
            aria-expanded={expanded}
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
            className="repository-component-inspect"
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
            <Braces aria-hidden="true" />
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

function FitControls() {
  const flow = useReactFlow();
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
  const { root, pages, expandedIds, selectedId, onToggle, onInspect } = props;
  const graph = useMemo(() => {
    const records = new Map(
      pages.flatMap((page) => page.elements ?? []).map((element) => [element.id, element]),
    );
    const byScope = groupRepositoryElements(records.values());
    const visible = new Set<string>();
    const nodes: Node[] = [];

    function place(element: Element, x: number, y: number): { width: number; height: number } {
      visible.add(element.id);
      const childScope = element.expandableScopeId;
      const expanded = childScope !== undefined && expandedIds.has(childScope);
      const position = { x, y };
      nodes.push({
        id: element.id,
        position,
        type: 'component',
        width: cardWidth,
        draggable: false,
        data: { element, expanded, selected: selectedId === element.id, onToggle, onInspect },
      } satisfies ComponentNode);
      if (!expanded || !childScope) return { width: cardWidth, height: rowHeight };

      let nextY = y + rowHeight;
      let width = cardWidth;
      for (const child of byScope.get(childScope) ?? []) {
        if (visible.has(child.id)) continue;
        const bounds = place(child, x + groupInset, nextY);
        nextY += bounds.height;
        width = Math.max(width, bounds.width + groupInset);
      }
      nodes.push({
        id: `outline-${element.id}`,
        position: { x: x - 10, y: y - 10 },
        style: { width: width + 20, height: nextY - y - 2 },
        data: {},
        type: 'group',
        zIndex: -1,
        selectable: false,
        draggable: false,
        className: 'repository-component-outline',
      });
      return { width: width + groupInset, height: nextY - y + groupInset };
    }

    let x = 30;
    for (const element of byScope.get(root) ?? []) {
      if (visible.has(element.id)) continue;
      x += place(element, x, 38).width + columnGap;
    }
    const relations = new Map(
      pages.flatMap((page) => page.relationships ?? []).map((relation) => [relation.id, relation]),
    );
    const edges: SourceEdge[] = [];
    for (const relation of relations.values()) {
      const from = visible.has(relation.sourceElementId)
        ? relation.sourceElementId
        : relation.sourceGroupElementId;
      const to = visible.has(relation.targetElementId)
        ? relation.targetElementId
        : relation.targetGroupElementId;
      if (!from || !to || !visible.has(from) || !visible.has(to)) continue;
      edges.push({
        id: relation.id,
        source: from,
        target: to,
        type: 'observed',
        markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--edge)' },
        data: {
          onInspect,
          active: selectedId === relation.id,
          label: relation.kind,
          inspection: {
            id: relation.id,
            claimId: relation.evidenceClaimId,
            scopeId: relation.evidenceScopeId ?? relation.scopeId,
            label: `Inspect ${relation.kind.toLowerCase()} from ${records.get(from)?.name} to ${records.get(to)?.name}`,
          },
        },
      });
    }
    return { nodes, edges };
  }, [root, pages, expandedIds, selectedId, onToggle, onInspect]);

  return (
    <div className="narys-map" aria-label="Repository relationships">
      <ReactFlow
        nodes={graph.nodes}
        edges={graph.edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultViewport={{ x: 65, y: 90, zoom: 1 }}
        nodesConnectable={false}
        elementsSelectable={false}
        minZoom={0.15}
      >
        <Background gap={24} size={1} />
        <FitControls />
      </ReactFlow>
    </div>
  );
}
