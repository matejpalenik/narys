import type { ExpandableLayout } from './expandable-flow';
import type { FlowTransition } from './flow-diagram';
import type { InlineSourceNavigation } from './source-navigation';
import type {
  ComponentPathStep,
  RelationshipEndpointPaths,
  RelationshipPresentation,
} from '../../view-contract';

export interface WorkflowRelationship {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly open: string;
  readonly label: string;
  readonly destination: string;
  readonly action?: string | undefined;
  readonly fromGroup?: string | undefined;
  readonly toGroup?: string | undefined;
  readonly endpointPaths?: RelationshipEndpointPaths | undefined;
  readonly presentation?: RelationshipPresentation | undefined;
}

export interface WorkflowRelationships {
  readonly mode: 'inline' | 'arrows' | 'inline-toggle';
  readonly items: readonly WorkflowRelationship[];
}

export function drawRelationships(
  diagram: ExpandableLayout['diagram'],
  items: readonly WorkflowRelationship[],
  navigation: InlineSourceNavigation,
  groupCollapsed = false,
): ExpandableLayout['diagram'] {
  const visible = new Map(diagram.states.map((state) => [state.id, state]));
  const grouped = new Map<string, { from: string; to: string; items: WorkflowRelationship[] }>();
  const endpoint = (
    id: string,
    group: string | undefined,
    path: readonly ComponentPathStep[] | undefined,
  ) =>
    path?.findLast(({ elementId }) => visible.has(elementId))?.elementId ??
    navigation
      .pathTo(id)
      .filter((state) => visible.has(state.id))
      .at(-1)?.id ??
    (visible.has(id) ? id : group);
  for (const relation of items) {
    const direct =
      relation.presentation?.kind === 'flow-step' || relation.presentation?.kind === 'flow-entry';
    const from = direct
      ? relation.from
      : endpoint(relation.from, relation.fromGroup, relation.endpointPaths?.sourcePath);
    const to = direct
      ? relation.to
      : endpoint(relation.to, relation.toGroup, relation.endpointPaths?.targetPath);
    if (!from || !to || from === to || !visible.has(from) || !visible.has(to)) continue;
    const key = groupCollapsed && !direct ? JSON.stringify([from, to]) : relation.id;
    const group = grouped.get(key);
    if (group) group.items.push(relation);
    else grouped.set(key, { from, to, items: [relation] });
  }
  const arrows: FlowTransition[] = [];
  for (const group of grouped.values()) {
    const from = visible.get(group.from);
    const to = visible.get(group.to);
    const [relation] = group.items;
    if (!from || !to || !relation) continue;
    if (
      relation.presentation?.kind === 'flow-entry' ||
      relation.presentation?.kind === 'flow-step'
    ) {
      arrows.push({
        from: from.id,
        to: to.id,
        label:
          relation.presentation.kind === 'flow-step' ? relation.presentation.condition : undefined,
        route: relation.presentation.kind === 'flow-step' ? relation.presentation.route : undefined,
      });
      continue;
    }

    const right = to.x - from.x >= 300;
    const left = from.x - to.x >= 300;
    const lane = right
      ? (from.x + 300 + to.x) / 2
      : left
        ? (to.x + 300 + from.x) / 2
        : Math.max(from.x, to.x) + 362;
    arrows.push({
      from: from.id,
      to: to.id,
      label: [...new Set(group.items.map((item) => item.label))].join(' / '),
      relationship: true,
      lane,
      across: right ? 'right' : left ? 'left' : undefined,
      route: right || left ? undefined : 'skip',
      handoff: {
        id: relation.id,
        inspectEvidence: groupCollapsed || undefined,
        action: groupCollapsed
          ? `Inspect ${relation.label.toLowerCase()} from ${from.title} to ${to.title}`
          : (relation.action ?? `${relation.label} ${relation.destination}`),
      },
      ...(group.items.length > 1 && { relationshipIds: group.items.map((item) => item.id) }),
    });
  }
  return { ...diagram, transitions: [...diagram.transitions, ...arrows] };
}
