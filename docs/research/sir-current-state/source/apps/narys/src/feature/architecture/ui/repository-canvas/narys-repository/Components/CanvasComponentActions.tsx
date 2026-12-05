import { Panel } from '@xyflow/react';
import { Braces, Move } from 'lucide-react';
import { Button } from '../Primitives/Button';
import { Popover, PopoverTrigger } from '../Primitives/Popover';
import { useRepositoryIntl } from '../repository-intl';
import { CanvasDirectionControls } from './CanvasDirectionControls';
import type { FlowCard } from './flow-types';

export function CanvasComponentActions({ card }: { readonly card: FlowCard['data'] }) {
  const { t } = useRepositoryIntl();
  const values = { title: card.state.title };
  return (
    <Panel
      position="bottom-right"
      className="canvas-component-actions"
      role="group"
      aria-label={t('nodeActions', values)}
    >
      <Button
        size="icon-sm"
        variant="outline"
        type="button"
        aria-label={t('nodeInspectFocused', values)}
        title={t('nodeInspectFocused', values)}
        data-canvas-inspect={card.state.id}
        onClick={card.onSelect}
      >
        <Braces aria-hidden="true" />
      </Button>
      {card.onMove && (
        <Popover>
          <PopoverTrigger
            size="icon-sm"
            aria-label={t('nodeMoveFocused', values)}
            title={t('nodeMoveFocused', values)}
          >
            <Move aria-hidden="true" />
          </PopoverTrigger>
          <CanvasDirectionControls
            title={t('nodeMoveFocused', values)}
            mode="move"
            side="top"
            announcement={t('nodeMoved', values)}
            onStep={(x, y) => card.onMove?.(x * 16, y * 16)}
          />
        </Popover>
      )}
    </Panel>
  );
}
