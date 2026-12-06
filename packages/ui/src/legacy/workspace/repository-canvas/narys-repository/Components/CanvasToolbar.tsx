import { Popover, PopoverTrigger } from '../Primitives/Popover';
import { CanvasDirectionControls } from './CanvasDirectionControls';
import { useRepositoryIntl } from '../repository-intl';
import { Toolbar, ToolbarButton } from '../Primitives/Toolbar';
import { Panel, useOptionsStore, useReactFlow, useViewportStore } from '@xyflow/react';
import { Maximize, Move } from 'lucide-react';

export function CanvasToolbar({ onFit }: { readonly onFit: () => void }) {
  const { t } = useRepositoryIntl();
  const { zoomIn, zoomOut, getViewport, setViewport } = useReactFlow();
  const minZoom = useOptionsStore((state) => state.minZoom);
  const maxZoom = useOptionsStore((state) => state.maxZoom);
  const atMinZoom = useViewportStore((state) => state.transform[2] <= minZoom);
  const atMaxZoom = useViewportStore((state) => state.transform[2] >= maxZoom);

  return (
    <Toolbar
      render={<Panel position="bottom-left" />}
      orientation="vertical"
      aria-label={t('toolbar')}
      className="react-flow__controls vertical"
    >
      <ToolbarButton
        className="react-flow__controls-button react-flow__controls-zoomin"
        title={t('zoomIn')}
        aria-label={t('zoomIn')}
        disabled={atMaxZoom}
        onClick={() => {
          void zoomIn();
        }}
      >
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path d="M32 18.133H18.133V32h-4.266V18.133H0v-4.266h13.867V0h4.266v13.867H32z" />
        </svg>
      </ToolbarButton>
      <ToolbarButton
        className="react-flow__controls-button react-flow__controls-zoomout"
        title={t('zoomOut')}
        aria-label={t('zoomOut')}
        disabled={atMinZoom}
        onClick={() => {
          void zoomOut();
        }}
      >
        <svg viewBox="0 0 32 5" aria-hidden="true">
          <path d="M0 0h32v4.2H0z" />
        </svg>
      </ToolbarButton>
      <ToolbarButton
        className="react-flow__controls-button"
        title={t('fitFlow')}
        aria-label={t('fitFlow')}
        onClick={onFit}
      >
        <Maximize size={12} aria-hidden="true" />
      </ToolbarButton>
      <Popover>
        <PopoverTrigger
          render={<ToolbarButton />}
          className="react-flow__controls-button"
          aria-label={t('panCanvas')}
          title={t('panCanvas')}
        >
          <Move size={12} aria-hidden="true" />
        </PopoverTrigger>
        <CanvasDirectionControls
          mode="pan"
          title={t('panCanvas')}
          onStep={(x, y) => {
            const viewport = getViewport();
            void setViewport({ ...viewport, x: viewport.x - x * 64, y: viewport.y - y * 64 });
          }}
        />
      </Popover>
    </Toolbar>
  );
}
