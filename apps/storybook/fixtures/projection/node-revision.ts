import type { Node } from '@narys/projection/model';
import type {
  ArchitectureComparisonResult,
  ArchitectureObservation,
} from '@narys/semantic-model/domain/architecture-comparison';
import type { NodeRevision } from '@narys/ui/components/revision-marker';

type ComparisonSide = Pick<NodeRevision, 'pairId' | 'side' | 'snapshotId'>;

/** Match only an explicit subject result on the side used to read the graph. */
export function nodeRevision(
  node: Node,
  binding: ComparisonSide,
  pair: ArchitectureComparisonResult,
): NodeRevision | undefined {
  if (
    node.identity !== 'primary' ||
    pair.outcome !== 'compared' ||
    pair.nature !== 'source-revision' ||
    pair.pairId !== binding.pairId ||
    pair[binding.side] !== binding.snapshotId
  )
    return undefined;

  const matches = (subject?: ArchitectureObservation) =>
    subject?.id === node.primaryId && subject.kind === node.recordKind;
  const before = binding.side === 'baseline';
  const changes = pair.subjectChanges.filter((change) => {
    if (change.kind === 'undetermined' && change.reason === 'ambiguous-correspondence')
      return (before ? change.competingBefore : change.candidates).some(matches);
    return before
      ? 'before' in change && matches(change.before)
      : 'after' in change && matches(change.after);
  });
  const [change] = changes;
  if (changes.length !== 1 || !change) return undefined;
  if (change.kind === 'added' || change.kind === 'removed') {
    const coverage = before ? pair.targetCoverage : pair.baselineCoverage;
    const subject = change.kind === 'added' ? change.after : change.before;
    if (change.assessedAt !== coverage.scopeId || !coverage.completeKinds.includes(subject.kind))
      return undefined;
  }
  const identity = { ...binding, nodeId: node.id, recordId: node.primaryId };
  return change.kind === 'undetermined'
    ? { ...identity, kind: change.kind, reason: change.reason }
    : { ...identity, kind: change.kind };
}
