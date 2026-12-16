import type { Node } from '@narys/projection/model';
import { Check, CircleHelp, FileDiff, Minus, MoveRight, Pencil, Plus } from 'lucide-react';
import { Badge } from '#components/badge';
import { cn } from '#lib/utils';

const markers = {
  added: ['Added', Plus],
  removed: ['Removed', Minus],
  undetermined: ['Undetermined', CircleHelp],
  modified: ['Modified', Pencil],
  relocated: ['Relocated', MoveRight],
  unchanged: ['Unchanged', Check],
  'source-only': ['Source only', FileDiff],
} as const;

const reasons = {
  'insufficient-coverage': 'The comparison does not cover enough of this record type.',
  'insufficient-evidence': 'There is too little source evidence to compare this record.',
  'ambiguous-correspondence': 'Several records could match across revisions.',
};

/** Projected display data for one primary node on an exact comparison side. */
export type NodeRevision = {
  readonly pairId: string;
  readonly side: 'baseline' | 'target';
  readonly snapshotId: string;
  readonly nodeId: Node['id'];
  readonly recordId: string;
} & (
  | { readonly kind: 'undetermined'; readonly reason: keyof typeof reasons }
  | { readonly kind: Exclude<keyof typeof markers, 'undetermined'> }
);

export function RevisionMarker({ revision }: { readonly revision: NodeRevision }) {
  const [label, Icon] = markers[revision.kind];
  const reason = revision.kind === 'undetermined' ? reasons[revision.reason] : undefined;
  return (
    <Badge
      variant="secondary"
      data-change={revision.kind}
      title={reason}
      className={cn(
        'relative h-6 rounded-xs border-0 bg-muted px-1.5 py-1 text-foreground [&>svg]:size-4!',
        'before:absolute before:inset-0 before:rounded-[inherit]',
        revision.kind === 'added' &&
          'bg-green-50 text-green-800 before:border before:border-current dark:bg-green-950 dark:text-green-300',
        revision.kind === 'removed' &&
          'bg-red-50 text-red-800 before:border before:border-current dark:bg-red-950 dark:text-red-300',
        revision.kind === 'undetermined' &&
          'before:border before:border-dashed before:border-[color:var(--muted-foreground)]',
      )}
    >
      <Icon aria-hidden="true" />
      {label}
      {reason && <span className="sr-only">. {reason}</span>}
    </Badge>
  );
}
