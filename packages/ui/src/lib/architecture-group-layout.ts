import type { Node, PrimaryNode } from '@narys/projection/model';
import type { ArchitectureFlowNode } from '#components/architecture-flow';
import type { NodeControls } from '#components/architecture-node';

const inset = 16;
const gap = 12;

export function groupMeasureKey(node: Node) {
  return node.identity === 'primary' && node.mode === 'expanded' ? 'heading:' + node.id : node.id;
}

// Arrange one complete projected subtree. Sibling order has no control-flow meaning.
export function layoutArchitectureGroup(
  nodes: readonly PrimaryNode[],
  width: number,
  heights: ReadonlyMap<string, number>,
  expansionFor?: (id: string) => NodeControls['expansion'],
) {
  const children = new Map<string, PrimaryNode[]>();
  const roots = nodes.filter((node) => node.parentNodeId === undefined);
  const [root] = roots;
  if (roots.length !== 1 || !root) throw new Error('Expected one group root');
  if (new Set(nodes.map((node) => node.id)).size !== nodes.length)
    throw new Error('Duplicate group placement');
  for (const node of nodes) {
    if (!node.parentNodeId) continue;
    const siblings = children.get(node.parentNodeId) ?? [];
    siblings.push(node);
    children.set(node.parentNodeId, siblings);
  }

  const placements: ArchitectureFlowNode[] = [];
  function place(
    node: PrimaryNode,
    parent: PrimaryNode | undefined,
    available: number,
    y: number,
  ): number {
    const members = children.get(node.id) ?? [];
    const expanded = node.mode === 'expanded';
    if (members.length > 0 && !expanded) throw new Error('Group parent is not expanded');
    const expansion = expansionFor?.(node.id);
    const placement: ArchitectureFlowNode = {
      id: node.id,
      type: 'architecture',
      data: { node, handles: [], ...(expansion && { controls: { expansion } }) },
      ariaLabel: parent ? `${node.label} in ${parent.label}` : node.label,
      ...(parent && { parentId: parent.id, extent: 'parent' }),
      position: { x: inset, y },
      width: available,
      draggable: false,
      deletable: false,
    };
    placements.push(placement);
    if (!expanded) {
      placement.height = heights.get(groupMeasureKey(node)) ?? 72;
      return placement.height;
    }

    // The full node header already includes the gap above its first member.
    let bottom = expansion ? 72 - gap : inset + (heights.get(groupMeasureKey(node)) ?? 20);
    for (const child of members) {
      bottom += gap;
      bottom += place(child, node, available - inset * 2, bottom);
    }
    placement.height = bottom + inset;
    return placement.height;
  }

  const height = place(root, undefined, width, inset);
  if (placements.length !== nodes.length) throw new Error('Disconnected group placement');
  return { placements, height: height + inset * 2 };
}
