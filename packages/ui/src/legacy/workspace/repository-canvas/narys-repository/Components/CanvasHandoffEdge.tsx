import { useRepositoryIntl } from '../repository-intl';
import { memo } from 'react';
import { ArrowRight } from 'lucide-react';
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type EdgeProps } from '@xyflow/react';
import { Button } from '../Primitives/Button';
import type { HandoffEdge } from './flow-types';

export const CanvasHandoffEdge = memo(function CanvasHandoffEdge({
  id,
  label,
  data,
  markerEnd,
  style,
  ...endpoints
}: EdgeProps<HandoffEdge>) {
  const { term } = useRepositoryIntl();
  const visibleLabel = typeof label === 'string' ? term(label) : label;
  const [smoothPath, smoothX, smoothY] = getSmoothStepPath(endpoints);
  const { sourceX, sourceY, targetX, targetY } = endpoints;
  const lane = data?.lane;
  const path =
    lane === undefined ? smoothPath : `M ${sourceX} ${sourceY} H ${lane} V ${targetY} H ${targetX}`;
  const x = lane ?? smoothX;
  const y = lane === undefined ? smoothY : (sourceY + targetY) / 2;
  return (
    <>
      <BaseEdge id={id} path={path} {...(markerEnd && { markerEnd })} {...(style && { style })} />
      {data && (
        <EdgeLabelRenderer>
          <Button
            type="button"
            variant="outline"
            className="posthog-flow-handoff nodrag nopan"
            data-handoff-control={`edge-${data.id}`}
            data-relationship={data.relationship || undefined}
            data-dimmed={data.dimmed || undefined}
            aria-label={[typeof visibleLabel === 'string' ? visibleLabel : '', term(data.action)]
              .filter(Boolean)
              .join(' ')}
            onClick={() => data.onFollow(data.id)}
            style={{ transform: `translate(-50%, -50%) translate(${x}px,${y}px)` }}
          >
            {visibleLabel}
            <ArrowRight size={13} aria-hidden="true" />
          </Button>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
