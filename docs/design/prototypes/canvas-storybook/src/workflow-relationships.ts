import type { ExpandableLayout } from "./expandable-flow";
import type { FlowTransition } from "./posthog-purge-review";
import type { InlineSourceNavigation } from "./source-navigation";

export interface WorkflowRelationship {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly open: string;
  readonly label: string;
  readonly destination: string;
}

export interface WorkflowRelationships {
  readonly mode: "inline" | "arrows" | "inline-toggle";
  readonly items: readonly WorkflowRelationship[];
}

export function drawRelationships(diagram: ExpandableLayout["diagram"], items: readonly WorkflowRelationship[],
  navigation: InlineSourceNavigation): ExpandableLayout["diagram"] {
  const visible = new Map(diagram.states.map(state => [state.id, state]));
  const arrows: FlowTransition[] = [];
  for (const relation of items) {
    const from = visible.get(relation.from);
    const endpoint = navigation.pathTo(relation.to).filter(state => visible.has(state.id)).at(-1);
    const to = endpoint && visible.get(endpoint.id);
    if (!from || !to || from.id === to.id) continue;

    const right = to.x - from.x >= 300;
    const left = from.x - to.x >= 300;
    const lane = right ? (from.x + 300 + to.x) / 2 : left ? (to.x + 300 + from.x) / 2 : Math.max(from.x, to.x) + 362;
    arrows.push({
      from: from.id, to: to.id, label: relation.label, relationship: true, lane,
      across: right ? "right" : left ? "left" : undefined,
      route: right || left ? undefined : "skip",
      handoff: { id: relation.id, action: `${relation.label} ${relation.destination}` },
    });
  }
  return { ...diagram, transitions: [...diagram.transitions, ...arrows] };
}
