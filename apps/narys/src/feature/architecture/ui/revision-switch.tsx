import { Button } from '../../../ui/primitives/button';

const RevisionSide = { before: 'before', after: 'after' } as const;
export type RevisionSide = keyof typeof RevisionSide;

/** Supplies the two pinned commits and the currently displayed side. */
export interface RevisionSwitchProps {
  readonly revisions: Readonly<Record<RevisionSide, string>>;
  readonly side: RevisionSide;
  readonly onSide: (side: RevisionSide) => void;
}

/** Lets engineers compare either side of one immutable merge interval. */
export function RevisionSwitch({ revisions, side, onSide }: RevisionSwitchProps) {
  return (
    <div className="revision-switch" role="group" aria-label="Compare revisions">
      {[RevisionSide.before, RevisionSide.after].map((value) => (
        <Button
          key={value}
          variant="ghost"
          type="button"
          aria-pressed={side === value}
          onClick={() => onSide(value)}
        >
          <span>{value === RevisionSide.before ? 'Before' : 'After'}</span>
          <code title={revisions[value]}>{revisions[value].slice(0, 7)}</code>
        </Button>
      ))}
    </div>
  );
}
