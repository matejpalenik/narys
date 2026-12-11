import type { FlowState, FlowTransition } from './flow-diagram';

class ScopedFlowTree {
  private constructor() {}

  public static exceptionTransfer(this: void, label: string | undefined): boolean | undefined {
    return label === 'Exception' || label === 'Throw' || label?.startsWith('Exception · ');
  }

  public static terminalError(this: void, state: FlowState | undefined): boolean {
    return (
      state?.kind === 'throw' &&
      state.kindLabel !== 'Exception boundary' &&
      state.kindLabel !== 'Catch'
    );
  }

  public static planScopedTree(
    this: void,
    owner: FlowState,
    children: readonly FlowState[],
    edges: readonly FlowTransition[],
    continuation: ReadonlySet<string>,
  ): {
    rows: Map<string, number>;
    columns: Map<string, number>;
    feedback: Set<FlowTransition>;
    sideLanes: Map<number, string>;
  } {
    const order = new Map(children.map(({ id }, index) => [id, index]));
    const nodes = new Map(children.map((node) => [node.id, node]));
    const outgoing = new Map<string, FlowTransition[]>();
    const feedback = new Set<FlowTransition>();
    for (const edge of edges) {
      if (!nodes.has(edge.from) || !nodes.has(edge.to)) continue;
      if (owner.kind === 'loop' && edge.to === children[0]?.id) {
        feedback.add(edge);
        continue;
      }
      const group = outgoing.get(edge.from) ?? [];
      group.push(edge);
      outgoing.set(edge.from, group);
    }
    const side = (edge: FlowTransition) =>
      ScopedFlowTree.exceptionTransfer(edge.label) ||
      ScopedFlowTree.terminalError(nodes.get(edge.to));
    const shouldContinueInParent = (id: string) => owner.kind !== 'loop' && continuation.has(id);
    const priority = (edge: FlowTransition) =>
      side(edge)
        ? ScopedFlowTree.exceptionTransfer(edge.label)
          ? 3
          : 2
        : edge.label === 'Normal flow'
          ? 0
          : 1;
    for (const group of outgoing.values()) {
      group.sort(
        (a, b) => priority(a) - priority(b) || (order.get(a.to) ?? 0) - (order.get(b.to) ?? 0),
      );
    }

    const visited = new Set<string>();
    const ancestors = new Set<string>();
    const reverseOrder: string[] = [];
    function visit(id: string) {
      if (visited.has(id)) return;
      visited.add(id);
      ancestors.add(id);
      for (const edge of outgoing.get(id) ?? []) {
        if (ancestors.has(edge.to)) feedback.add(edge);
        else visit(edge.to);
      }
      ancestors.delete(id);
      reverseOrder.push(id);
    }
    for (const child of children) visit(child.id);
    const forward = (id: string) => (outgoing.get(id) ?? []).filter((edge) => !feedback.has(edge));
    const ranks = new Map<string, number>();
    const columns = new Map<string, number>();
    const reached = new Set<string>();
    for (const id of reverseOrder.reverse()) {
      for (const { to } of forward(id)) {
        ranks.set(to, Math.max(ranks.get(to) ?? 0, (ranks.get(id) ?? 0) + 1));
        reached.add(to);
      }
    }
    const cleanupRow = Math.max(0, ...ranks.values()) + 1;
    for (const { from, to, label } of edges) {
      if (
        from === owner.id &&
        nodes.has(to) &&
        !reached.has(to) &&
        label?.startsWith('Finally entry')
      ) {
        ranks.set(to, cleanupRow);
      }
    }

    function follow(start: string, column: number) {
      let id: string | undefined = start;
      while (id && !columns.has(id)) {
        columns.set(id, column);
        const outward = shouldContinueInParent(id);
        id = forward(id).find(
          (edge) =>
            !columns.has(edge.to) &&
            (column > 0 ||
              (!side(edge) &&
                (!outward || edge.label === 'Normal flow' || continuation.has(edge.to)))),
        )?.to;
      }
    }
    for (const child of children) if (!reached.has(child.id)) follow(child.id, 0);
    let nextColumn = 0;
    for (const id of columns.keys()) {
      for (const { to } of forward(id)) if (!columns.has(to)) follow(to, ++nextColumn);
    }

    const occupied = new Set<string>();
    const rows = new Map<string, number>();
    for (const { id } of [...children].sort(
      (a, b) => (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0),
    )) {
      const column = columns.get(id) ?? 0;
      let row = ranks.get(id) ?? 0;
      while (occupied.has(`${column}/${row}`)) row++;
      rows.set(id, row);
      occupied.add(`${column}/${row}`);
    }
    const sideLanes = new Map<number, string>();
    for (let column = 1; column <= nextColumn; column++) {
      if ([...continuation].some((id) => columns.get(id) === column)) continue;
      const laneEdges = edges.filter(
        (edge) => !feedback.has(edge) && columns.get(edge.from) === column,
      );
      if (laneEdges.some((edge) => columns.get(edge.to) !== column)) continue;
      const entries = edges.filter(
        (edge) =>
          !feedback.has(edge) &&
          columns.has(edge.from) &&
          columns.get(edge.from) !== column &&
          columns.get(edge.to) === column,
      );
      const [fork] = entries;
      if (!fork || columns.get(fork.from) !== 0 || entries.some(({ from }) => from !== fork.from))
        continue;
      const continues =
        shouldContinueInParent(fork.from) ||
        forward(fork.from).some(({ to }) => columns.get(to) === 0);
      if (continues) sideLanes.set(column, fork.from);
    }
    return { rows, columns, feedback, sideLanes };
  }
}

export const exceptionTransfer = ScopedFlowTree.exceptionTransfer;
export const terminalError = ScopedFlowTree.terminalError;
export const planScopedTree = ScopedFlowTree.planScopedTree;
