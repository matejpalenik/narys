import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, type EdgeProps } from '@xyflow/react';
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
  return (
    <>
      <BaseEdge id={id} path={path} {...(markerEnd && { markerEnd })} {...(style && { style })} />
      {label && (
        <EdgeLabelRenderer>
          <div
            className="posthog-flow-label"
            data-loop={data?.loop || undefined}
            data-crossing={data?.crossing || undefined}
            data-dimmed={data?.dimmed || undefined}
            style={{
              transform: `translate(-50%, -50%) translate(${lane}px,${(sourceY + targetY) / 2}px)`,
            }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
