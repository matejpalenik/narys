'use client';

import type { PrimaryNode } from '@narys/projection/model';
import { useId, useState } from 'react';
import { ArchitectureNode } from '#components/architecture-node';
import { Button } from '#components/button';
import { Card } from '#components/card';
import type { NodeRevision } from '#components/revision-marker';
import { Separator } from '#components/separator';

type Subject = {
  readonly node: PrimaryNode;
  readonly revision: NodeRevision;
  readonly move?: { readonly before: string; readonly after: string };
};

/** Projected subjects from one authorized source-revision preview. */
export type RevisionComparisonData = {
  readonly pairId: string;
  readonly baseline: string;
  readonly target: string;
  readonly purpose: 'branch-landing' | 'pull-request-contribution';
} & (
  | { readonly outcome: 'work-limited' | 'incompatible' }
  | {
      readonly outcome: 'compared';
      readonly changedSubjectCount: number;
      readonly subjects: readonly Subject[];
    }
);

type Props<T = RevisionComparisonData | null> = {
  comparison: T;
  defaultSelectedId?: string | undefined;
};

const pageSize = 3;
const captions = {
  added: 'Assessed addition',
  removed: 'Assessed removal',
  modified: 'Structure changed',
  relocated: 'Path changed',
  'source-only': 'Source changed',
  unchanged: 'No change',
  'insufficient-coverage': 'Insufficient coverage',
  'insufficient-evidence': 'Insufficient evidence',
  'ambiguous-correspondence': 'Ambiguous match',
};

function explanation({ revision, move }: Subject) {
  const baseline = revision.side === 'baseline';
  switch (revision.kind) {
    case 'added':
      return 'The target contains this subject. The complete baseline inventory for this record type confirms it was absent.';
    case 'removed':
      return 'The baseline contains this subject. The complete target inventory for this record type confirms it was removed.';
    case 'modified':
      return 'The comparison matched this subject across both snapshots and found a change in its structure.';
    case 'source-only':
      return 'The source changed while the compared structure stayed the same. The effect on runtime behavior is unknown.';
    case 'relocated':
      return move
        ? `The comparison verified a move from ${move.before} to ${move.after}.`
        : 'The comparison matched this subject at a different location.';
    case 'unchanged':
      return 'The comparison found no difference in this subject.';
    case 'undetermined':
      if (revision.reason === 'ambiguous-correspondence')
        return 'Several records could match this subject across snapshots.';
      if (revision.reason === 'insufficient-evidence')
        return 'The available source evidence cannot establish whether this subject changed.';
      return baseline
        ? 'Target coverage for this record type is incomplete. The comparison cannot establish whether this subject was removed.'
        : 'Baseline coverage for this record type is incomplete. The comparison cannot establish whether this subject was added.';
  }
}

function Snapshot({ label, id, full }: { label: string; id: string; full: boolean }) {
  const digest = id.slice(id.lastIndexOf(':') + 1);
  return (
    <div className="flex items-start gap-3 bg-muted px-3 py-2 text-foreground">
      <dt className="font-medium">{label}</dt>
      <dd dir="ltr" className="min-w-0 font-mono [overflow-wrap:anywhere]">
        {full || digest.length <= 12 ? id : digest.slice(0, 12) + '…'}
      </dd>
    </div>
  );
}

function Results({
  comparison,
  defaultSelectedId,
}: Props<Extract<RevisionComparisonData, { outcome: 'compared' }>>) {
  const { subjects, changedSubjectCount } = comparison;
  const [selectedId, select] = useState(defaultSelectedId);
  const [page, setPage] = useState(() => {
    const index = subjects.findIndex(({ node }) => node.id === defaultSelectedId);
    return Math.max(0, Math.floor(index / pageSize));
  });
  const currentPage = Math.min(page, Math.max(0, Math.ceil(subjects.length / pageSize) - 1));
  const first = currentPage * pageSize;
  const visible = subjects.slice(first, first + pageSize);
  const selected = visible.find(({ node }) => node.id === selectedId);
  if (changedSubjectCount === 0)
    return <p role="status">No subject differences were reported for this pair.</p>;
  if (!visible.length) return <p role="status">Subject results are unavailable.</p>;
  function show(next: number) {
    select(undefined);
    setPage(next);
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="font-mono text-muted-foreground">
          {first + 1}
          {visible.length > 1 && '–' + (first + visible.length)} of {changedSubjectCount}{' '}
          {changedSubjectCount === 1 ? 'result' : 'results'}
        </p>
        {subjects.length > pageSize && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={first === 0}
              focusableWhenDisabled
              className="aria-disabled:opacity-50"
              onClick={() => show(currentPage - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={first + pageSize >= subjects.length}
              focusableWhenDisabled
              className="aria-disabled:opacity-50"
              onClick={() => show(currentPage + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </div>
      {subjects.length < changedSubjectCount && (
        <p>
          Only {subjects.length} {subjects.length === 1 ? 'result is' : 'results are'} available in
          this preview.
        </p>
      )}
      <ul className="grid gap-3 @min-[588px]:grid-cols-2 @min-[888px]:grid-cols-3">
        {visible.map(({ node, revision }) => (
          <li key={node.id} className="flex min-w-0 flex-col gap-2">
            <ArchitectureNode
              node={node}
              revision={revision}
              className="w-full"
              selected={node.id === selectedId}
              onSelectedChange={(pressed) => select(pressed ? node.id : undefined)}
            />
            <span className="text-muted-foreground">
              {revision.side === 'baseline' ? 'Baseline' : 'Target'} /{' '}
              {captions[revision.kind === 'undetermined' ? revision.reason : revision.kind]}
            </span>
          </li>
        ))}
      </ul>
      <div aria-live="polite" aria-atomic="true" className="empty:hidden">
        {selected && (
          <div className="flex flex-col gap-3">
            <Separator decorative />
            <div className="grid gap-1 [overflow-wrap:anywhere]">
              <h3 dir="auto" className="font-heading text-sm font-semibold">
                {selected.node.label}
              </h3>
              <p className="text-muted-foreground">{explanation(selected)}</p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function ComparisonCard({ comparison, defaultSelectedId }: Props<RevisionComparisonData>) {
  const [full, setFull] = useState(false);
  const title = useId();
  return (
    <Card
      role="region"
      aria-labelledby={title}
      className="@container w-full max-w-236 min-w-0 gap-4 rounded-sm p-4 leading-4 ring-0 inset-ring inset-ring-border"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="grid gap-1">
          <h2 id={title} className="font-heading text-lg font-semibold">
            Revision comparison
          </h2>
          <p className="text-muted-foreground">
            {comparison.purpose === 'branch-landing'
              ? 'Branch landing'
              : 'Pull request contribution'}{' '}
            · Source revision
          </p>
        </div>
        <Button variant="outline" onClick={() => setFull(!full)}>
          {full ? 'Short IDs' : 'Full IDs'}
        </Button>
      </div>
      <dl className="grid gap-3 @min-[480px]:grid-cols-2">
        <Snapshot label="Baseline" id={comparison.baseline} full={full} />
        <Snapshot label="Target" id={comparison.target} full={full} />
      </dl>
      {comparison.outcome === 'compared' ? (
        <Results comparison={comparison} defaultSelectedId={defaultSelectedId} />
      ) : (
        <p role="status">
          {comparison.outcome === 'incompatible'
            ? 'These snapshots use incompatible analysis policies. No comparison is available.'
            : 'This pair exceeds the comparison work limit. No results are available.'}
        </p>
      )}
    </Card>
  );
}

export function RevisionComparison({ comparison, ...props }: Props) {
  if (!comparison) return null;
  const { pairId, baseline, target } = comparison;
  if (
    comparison.outcome === 'compared' &&
    (comparison.changedSubjectCount < comparison.subjects.length ||
      comparison.subjects.some(
        ({ node, revision }) =>
          revision.pairId !== pairId ||
          revision.snapshotId !== comparison[revision.side] ||
          revision.nodeId !== node.id ||
          revision.recordId !== node.primaryId ||
          revision.kind === 'unchanged' ||
          (revision.kind === 'added' && revision.side !== 'target') ||
          (revision.kind === 'removed' && revision.side !== 'baseline'),
      ))
  )
    return null;
  return (
    <ComparisonCard
      key={JSON.stringify([pairId, baseline, target])}
      comparison={comparison}
      {...props}
    />
  );
}
