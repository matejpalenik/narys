import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, type EdgeProps } from '@xyflow/react';
import { Button } from '../Primitives/Button';
import type { BendEdge } from './flow-types';

export const CanvasBendEdge = memo(function CanvasBendEdge({
  id,
  sourceX: handleSourceX,
  sourceY: handleSourceY,
  targetX: handleTargetX,
  targetY: handleTargetY,
  data,
  label,
  markerEnd,
  style,
}: EdgeProps<BendEdge>) {
  const { x: sourceX, y: sourceY } = data?.sourcePoint ?? { x: handleSourceX, y: handleSourceY };
  const { x: targetX, y: targetY } = data?.targetPoint ?? { x: handleTargetX, y: handleTargetY };
  const lane = data?.lane ?? sourceX;
  const straight = data?.straight;
  const forward = data?.forward;
  const branchY = targetY - Math.min(42, (targetY - sourceY) / 2);
  const start = data?.headerEndpoint === 'source' ? sourceY + 10 : sourceY;
  const end = data?.headerEndpoint === 'target' ? targetY + 10 : targetY;
  const lead = start === sourceY ? '' : ` V ${start}`;
  const tail = end === targetY ? '' : ` V ${targetY}`;
  const path = straight
    ? `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`
    : forward
      ? `M ${sourceX} ${sourceY} V ${branchY} H ${targetX} V ${targetY}`
      : `M ${sourceX} ${sourceY}${lead} H ${lane} V ${end} H ${targetX}${tail}`;
  const labelX = forward || straight ? (sourceX + targetX) / 2 : lane;
  const labelY = forward && !straight ? branchY : (start + end) / 2;
  const labelProps = {
    'data-loop': data?.loop || undefined,
    'data-crossing': data?.crossing || undefined,
    'data-dimmed': data?.dimmed || undefined,
    'data-quiet-label': data?.quietLabel || undefined,
    style: {
      transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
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
