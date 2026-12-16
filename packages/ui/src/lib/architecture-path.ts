import type { Node, PrimaryNode, RelationEdge } from '@narys/projection/model';
import { Position } from '@xyflow/react';
import { architectureEdge } from '#components/architecture-edge';
import type { ArchitectureFlowNode } from '#components/architecture-flow';
import type { ConnectionHandleProps } from '#components/connection-handle';
import { layoutArchitectureGroup } from '#lib/architecture-group-layout';

type Path = {
  nodes: readonly Node[];
  edges: readonly RelationEdge[];
};

// A path is either a directed chain or a parent-first slice of an expanded group.
// Membership has no implied control-flow direction.
export function layoutArchitecturePath({ nodes, edges }: Path, width: number, height: number) {
  if (!edges.length) {
    if (!nodes.every((node): node is PrimaryNode => node.identity === 'primary'))
      throw new Error('Expected primary group members');
    const preferred = 288 + 32 * (nodes.length - 1);
    const group = layoutArchitectureGroup(
      nodes,
      Math.min(preferred, Math.max(288, width - 32)),
      new Map(),
    );
    return { nodes: group.placements, edges: [] };
  }
  if (edges.length !== nodes.length - 1) throw new Error('Expected a connected path');
  const horizontal = width >= 1120;
  const stride = height < 468 ? 112 : 152;
  const nodeWidth = horizontal ? 240 : 288;
  const links = edges.map((edge, i) => {
    const source = nodes[i],
      target = nodes[i + 1];
    if (!source || !target || edge.sourceNodeId !== source.id || edge.targetNodeId !== target.id)
      throw new Error('The path does not match the projected endpoints');
    return architectureEdge({ edge, source, target });
  });
  const placements = nodes.map((node, i): ArchitectureFlowNode => {
    const handles: ConnectionHandleProps[] = [];
    if (i > 0)
      handles.push({ type: 'target', position: horizontal ? Position.Left : Position.Top });
    if (i < edges.length)
      handles.push({ type: 'source', position: horizontal ? Position.Right : Position.Bottom });
    return {
      id: node.id,
      type: 'architecture',
      ariaLabel: node.label,
      position: horizontal ? { x: i * 420, y: 0 } : { x: 0, y: i * stride },
      width: nodeWidth,
      initialHeight: 72,
      // Place both edges before the first resize delivery. React Flow measures
      // the actual handle bounds on subsequent updates.
      handles: handles.map((anchor) => ({
        ...anchor,
        width: 8,
        height: 8,
        x: horizontal ? (anchor.type === 'source' ? nodeWidth : -8) : nodeWidth / 2 - 4,
        y: horizontal ? 32 : anchor.type === 'source' ? 72 : -8,
      })),
      data: { node, handles, fillWidth: true },
    };
  });
  return { nodes: placements, edges: links };
}
