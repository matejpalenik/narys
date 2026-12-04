import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, type EdgeProps } from '@xyflow/react';
import { Button } from '../Primitives/Button';
import type { BendEdge } from './flow-types';

export const CanvasBendEdge = memo(function CanvasBendEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
  label,
  markerEnd,
  style,
}: EdgeProps<BendEdge>) {
  const lane = data?.lane ?? sourceX;
  const path = `M ${sourceX} ${sourceY} H ${lane} V ${targetY} H ${targetX}`;
  const labelProps = {
    'data-loop': data?.loop || undefined,
    'data-crossing': data?.crossing || undefined,
    'data-dimmed': data?.dimmed || undefined,
    style: {
      transform: `translate(-50%, -50%) translate(${lane}px,${(sourceY + targetY) / 2}px)`,
    },
  };
  const inspection = data?.inspection;
  return (
    <>
      <BaseEdge id={id} path={path} {...(markerEnd && { markerEnd })} {...(style && { style })} />
      {label && (
        <EdgeLabelRenderer>
          {inspection ? (
            <Button
              {...labelProps}
              type="button"
              variant="ghost"
              className="posthog-flow-label nodrag nopan"
              data-evidence
              data-handoff-control={`edge-${inspection.id}`}
              aria-label={
                typeof label === 'string' ? `${label} · ${inspection.action}` : inspection.action
              }
              title={inspection.action}
              onClick={() => inspection.onInspect(inspection.id)}
            >
              {label}
            </Button>
          ) : (
            <div className="posthog-flow-label" {...labelProps}>
              {label}
            </div>
          )}
        </EdgeLabelRenderer>
      )}
    </>
  );
});
