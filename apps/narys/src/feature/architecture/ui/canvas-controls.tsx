import { Maximize, Minus, Plus } from 'lucide-react';
import { Button } from '../../../ui/primitives/button';

/** Supplies viewport actions without coupling the controls to a graph implementation. */
export interface CanvasControlsProps {
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onFit: () => void;
  readonly className?: string;
}

/** Renders the shared canvas toolbar using shadcn buttons. */
export function CanvasControls({ onZoomIn, onZoomOut, onFit, className }: CanvasControlsProps) {
  return (
    <div className={className} role="group" aria-label="Canvas tools">
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label="Zoom in"
        onClick={onZoomIn}
      >
        <Plus aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label="Zoom out"
        onClick={onZoomOut}
      >
        <Minus aria-hidden="true" />
      </Button>
      <Button type="button" variant="outline" size="icon-sm" aria-label="Fit view" onClick={onFit}>
        <Maximize aria-hidden="true" />
      </Button>
    </div>
  );
}
