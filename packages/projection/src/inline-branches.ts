import type { FlowQualifier } from '../contract/generated/model';
import type { BranchNavigationResult } from './branch-navigation';

type Selection = {
  readonly snapshotId: string;
  readonly context:
    | { readonly kind: 'contextless' }
    | { readonly kind: 'selected'; readonly ids: readonly string[] };
  readonly targetId: string;
  readonly ownerId: string;
};

export type InlineBranchLink = {
  readonly source: string;
  readonly target: string;
  readonly kind: FlowQualifier['transitionKind'];
  readonly caseExpression?: string;
  readonly witnesses: readonly string[];
};

/** Contract a scoped BranchNavigation result onto the records displayed for one callable.
 * One row per path, including empty rows for paths without a further displayed endpoint.
 * Only contiguous steps can witness a link. Never splice in a sibling path or exception.
 */
export class InlineBranches {
  private constructor() {}

  public static project(
    result: BranchNavigationResult,
    scope: Selection & { readonly recordIds: ReadonlySet<string> },
  ): readonly (readonly InlineBranchLink[])[] {
    const { snapshotId, context, targetId, ownerId, recordIds } = scope;
    const recorded = result.context;
    if (
      result.snapshotId !== snapshotId ||
      result.ownerId !== ownerId ||
      result.targetId !== targetId ||
      recorded.kind !== context.kind ||
      (recorded.kind === 'selected' &&
        context.kind === 'selected' &&
        (recorded.ids.length !== context.ids.length ||
          context.ids.some((id, i) => recorded.ids[i] !== id))) ||
      !recordIds.has(targetId)
    )
      throw Error('Incompatible inline branch scope.');
    return result.paths.map(({ steps }) => {
      if (!result.entryTransitionIds.length || !steps.length)
        throw Error('Unwitnessed branch entry.');
      const links: InlineBranchLink[] = [];
      let source = targetId;
      let start = 0;
      for (const [index, step] of steps.entries()) {
        if (!step.evidenceIds.length || (index > 0 && steps[index - 1]?.targetId !== step.sourceId))
          throw Error('Incomplete branch witness.');
        // A visible control point (for example an implicit return) has its own
        // endpoint. Only use its region when the point is folded into it.
        const target = recordIds.has(step.targetId) ? step.targetId : step.recordId;
        if (!recordIds.has(target) || target === source) continue;
        const segment = steps.slice(start, index + 1);
        // Repeated tests of the same expression belong to this hop. Keep the final
        // guard as its outcome, while a switch retains the original dispatch.
        const outcome =
          segment.findLast((s) => s.transitionKind === 'true' || s.transitionKind === 'false') ??
          segment.find((s) => s.transitionKind !== 'normal') ??
          step;
        links.push({
          source,
          target,
          kind: outcome.transitionKind,
          ...(outcome.caseExpression !== undefined && { caseExpression: outcome.caseExpression }),
          witnesses: segment.map((s) => s.id),
        });
        source = target;
        start = index + 1;
      }
      return links;
    });
  }
}
