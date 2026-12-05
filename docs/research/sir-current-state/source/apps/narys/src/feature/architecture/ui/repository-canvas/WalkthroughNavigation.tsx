import { ArrowLeft, ChevronRight } from 'lucide-react';
import { Button } from '../../../../ui/primitives/button';
import { RevisionSwitch, type RevisionSide } from './RevisionSwitch';
import type { WorkspaceScope } from './workspace-trail';

/** Keeps scope and the pinned comparison in view across canvas changes. */
export function WalkthroughNavigation({
  levels,
  handoff,
  mergeId,
  revisions,
  side,
  backLabel,
  contextLevels,
  onBack,
  onLevel,
  onSide,
}: {
  readonly levels: readonly WorkspaceScope[];
  readonly handoff?: string | undefined;
  readonly mergeId: number;
  readonly revisions: Readonly<Record<RevisionSide, string>>;
  readonly side: RevisionSide;
  readonly backLabel?: string | undefined;
  readonly contextLevels?: readonly string[] | undefined;
  readonly onBack: () => void;
  readonly onLevel: (id: string) => void;
  readonly onSide: (side: RevisionSide) => void;
}) {
  return (
    <div className="walkthrough-navigation">
      <nav className="walkthrough-trail" aria-label="Canvas location">
        <Button
          variant="ghost"
          size="sm"
          type="button"
          className="walkthrough-up"
          aria-label={backLabel ?? 'Back'}
          title={backLabel}
          onClick={onBack}
          disabled={!backLabel}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back</span>
        </Button>
        <ol>
          {levels.map((level, index) => {
            const current = !handoff && index === levels.length - 1;
            return (
              <li key={level.id}>
                {index > 0 && <ChevronRight size={13} aria-hidden="true" />}
                {current || contextLevels?.includes(level.id) ? (
                  <span aria-current={current ? 'location' : undefined}>{level.label}</span>
                ) : (
                  <Button variant="ghost" size="sm" type="button" onClick={() => onLevel(level.id)}>
                    {level.label}
                  </Button>
                )}
              </li>
            );
          })}
          {handoff && (
            <li>
              <ChevronRight size={13} aria-hidden="true" />
              <span aria-current="location">{handoff}</span>
            </li>
          )}
        </ol>
      </nav>
      <div className="walkthrough-revision">
        <span>PR #{mergeId}</span>
        <RevisionSwitch revisions={revisions} side={side} onSide={onSide} />
      </div>
    </div>
  );
}
