import { PopoverContent, PopoverTitle } from '../Primitives/Popover';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { useState } from 'react';
import type { RepositoryMessage } from '../messages';
import { useRepositoryIntl } from '../repository-intl';
import { Button } from '../Primitives/Button';

const directions = [
  { Icon: ArrowUp, move: 'moveUp', pan: 'panUp', x: 0, y: -1 },
  { Icon: ArrowLeft, move: 'moveLeft', pan: 'panLeft', x: -1, y: 0 },
  { Icon: ArrowDown, move: 'moveDown', pan: 'panDown', x: 0, y: 1 },
  { Icon: ArrowRight, move: 'moveRight', pan: 'panRight', x: 1, y: 0 },
] as const satisfies readonly {
  Icon: typeof ArrowUp;
  move: RepositoryMessage;
  pan: RepositoryMessage;
  x: number;
  y: number;
}[];

export function CanvasDirectionControls({
  title,
  mode,
  onStep,
  announcement,
  side = 'right',
}: {
  readonly title: string;
  readonly mode: 'move' | 'pan';
  readonly onStep: (x: number, y: number) => void;
  readonly announcement?: string | undefined;
  readonly side?: 'right' | 'top' | undefined;
}) {
  const { t } = useRepositoryIntl();
  const [updates, setUpdates] = useState(0);
  return (
    <PopoverContent className="canvas-direction-popover" side={side} sideOffset={6}>
      <PopoverTitle className="sr-only">{title}</PopoverTitle>
      <div className="canvas-directions" dir="ltr">
        {directions.map(({ Icon, x, y, ...labels }) => (
          <Button
            key={labels.move}
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t(labels[mode])}
            onClick={() => {
              onStep(x, y);
              setUpdates((previous) => previous + 1);
            }}
          >
            <Icon size={16} aria-hidden="true" />
          </Button>
        ))}
      </div>
      {announcement && (
        <span className="sr-only" role="status">
          {updates > 0 && <span key={updates}>{announcement}</span>}
        </span>
      )}
    </PopoverContent>
  );
}
