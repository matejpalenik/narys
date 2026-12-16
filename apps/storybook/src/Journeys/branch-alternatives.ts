import type { EdgeFork, ForkPath } from '@narys/ui/lib/edge-fork';
import type { InlineChoice } from '../../fixtures/projection/inline-branches';
import { PathLabels } from './path-labels';

type Guard = InlineChoice['branch']['paths'][number]['guards'][number];

function hasTest(step: Guard): step is Guard & { guardExpression: string } {
  return (
    !!step.guardExpression && (step.transitionKind === 'true' || step.transitionKind === 'false')
  );
}
export type BranchFork = Omit<EdgeFork, 'paths'> & {
  readonly paths: readonly (ForkPath & { readonly index: number })[];
};

export class BranchAlternatives {
  private constructor() {}

  // Use only the admitted transitions up to the displayed destination.
  // A later read of the same field is not a test of this branch.
  public static forEdge(
    choice: InlineChoice,
    target: string,
    indices: readonly number[],
  ): BranchFork | undefined {
    if (indices.length < 2) return;
    const labels = new PathLabels(choice.branch.result);
    const rows = indices.map((index) => {
      const first = choice.paths[index]?.[0];
      const steps = choice.branch.result.paths[index]?.steps;
      if (
        !first ||
        !steps ||
        !first.witnesses.length ||
        !first.witnesses.every((id, i) => steps[i]?.id === id && steps[i]?.evidenceIds.length)
      )
        return;
      const prefix = steps.slice(0, first.witnesses.length);
      const guards = prefix.filter((s) => s.guardId);
      if (!guards.every(hasTest)) return;
      const dispatch = prefix.find((s) => s.transitionKind !== 'normal');
      return { first, index, guards, dispatch, fallthrough: prefix.some((s) => s.fallthrough) };
    });
    const paths: (ForkPath & { index: number })[] = [];
    for (const row of rows) {
      if (!row) return;
      const { first, index, guards, fallthrough, dispatch } = row;
      const witnesses = first.witnesses;
      const id = JSON.stringify(witnesses);
      if (paths.some((p) => p.id === id)) return;
      const base = { index, id, witnesses };
      if (first.kind === 'case' || first.kind === 'default' || first.kind === 'case-unmatched') {
        if (
          dispatch?.transitionKind !== first.kind ||
          dispatch.caseExpression !== first.caseExpression
        )
          return;
        if (first.kind === 'case' && !first.caseExpression) return;
        const title =
          first.kind === 'case'
            ? 'Case ' + first.caseExpression
            : first.kind === 'default'
              ? 'Default'
              : 'No match';
        const detail = fallthrough ? 'Falls through' : undefined;
        paths.push({
          ...base,
          title,
          detail,
          description: detail ? title + ' · ' + detail : title,
        });
        continue;
      }
      const last = guards.at(-1);
      if (!last || last.transitionKind !== first.kind) return;
      const prior = guards.slice(0, -1);
      const other = rows.find(
        (candidate) =>
          candidate &&
          candidate.guards.length > guards.length &&
          prior.every((g, i) => g.id === candidate.guards[i]?.id) &&
          candidate.guards[prior.length]?.guardId === last.guardId &&
          candidate.guards[prior.length]?.transitionKind !== last.transitionKind,
      );
      const skipped = other?.guards[guards.length];
      const description = guards
        .map((g) => g.guardExpression + ' is ' + g.transitionKind)
        .join(', then ');
      const previous = prior.at(-1);
      // In longer chains give each reason a consistent position. A pair
      // has room to explain exactly which check ran or was skipped.
      let detail: string | undefined;
      if (rows.length > 2 || prior.length > 1) {
        detail = !prior.length
          ? 'First check'
          : prior.length === 1
            ? 'After 1 check'
            : 'After ' + prior.length + ' checks';
      } else if (previous) detail = labels.result(previous);
      else if (skipped) detail = labels.skipped(skipped);
      paths.push({ ...base, title: labels.result(last), detail, description });
    }
    paths.sort(
      (a, b) =>
        (choice.branch.paths[a.index]?.guards.length ?? 0) -
        (choice.branch.paths[b.index]?.guards.length ?? 0),
    );
    return { source: choice.item.node.id, target, paths };
  }
}
