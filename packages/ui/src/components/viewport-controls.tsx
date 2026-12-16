'use client';

import { Toolbar, ToolbarButton } from '@ui-sdk/react/toolbar';
import { Crosshair, Minus, Plus } from 'lucide-react';
import { Button } from '#components/button';
import { Separator } from '#components/separator';

type ViewportControlsProps = {
  zoom: number;
  minZoom: number;
  maxZoom: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFit: () => void;
};

const iconButton = (
  <Button
    variant="ghost"
    size="icon"
    className="focus-visible:ring-offset-2 focus-visible:ring-offset-popover aria-disabled:opacity-50"
  />
);

export function ViewportControls({
  zoom,
  minZoom,
  maxZoom,
  onZoomOut,
  onZoomIn,
  onFit,
}: ViewportControlsProps) {
  return (
    <Toolbar
      aria-label="Canvas viewport"
      className="flex items-center gap-1 rounded-sm bg-popover p-1 text-popover-foreground shadow-sm inset-ring inset-ring-border"
    >
      <ToolbarButton
        aria-label="Zoom out"
        title="Zoom out"
        disabled={zoom <= minZoom}
        onClick={onZoomOut}
        render={iconButton}
      >
        <Minus aria-hidden="true" />
      </ToolbarButton>
      <output aria-label="Zoom level" className="w-12 text-center font-mono text-xs font-medium">
        {Math.round(zoom * 100)}%
      </output>
      <ToolbarButton
        aria-label="Zoom in"
        title="Zoom in"
        disabled={zoom >= maxZoom}
        onClick={onZoomIn}
        render={iconButton}
      >
        <Plus aria-hidden="true" />
      </ToolbarButton>
      <Separator orientation="vertical" decorative className="h-4 data-vertical:self-center" />
      <ToolbarButton aria-label="Fit canvas" title="Fit canvas" onClick={onFit} render={iconButton}>
        <Crosshair aria-hidden="true" />
      </ToolbarButton>
    </Toolbar>
  );
}
