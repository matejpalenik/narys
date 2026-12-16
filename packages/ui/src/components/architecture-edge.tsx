'use client';

import type { Edge, Node } from '@narys/projection/model';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  MarkerType,
  Position,
  type Edge as FlowEdge,
  type EdgeProps,
} from '@xyflow/react';
import { memo, useId, useRef } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { ForkLayout, type ForkPath } from '#lib/edge-fork';
import { Tooltip, TooltipContent, TooltipTrigger } from '#components/tooltip';
import { Button } from '#components/button';
import { EdgeLabel } from '#components/edge-label';
import { edgePresentation } from '#lib/edge-presentation';
import { cn } from '#lib/utils';

type Presentation = ReturnType<typeof edgePresentation> & {
  witnesses?: readonly string[];
  hideUntilSelected: boolean;
  control?: boolean;
  shared?: boolean;
  outcome?: {
    name: string;
    quiet?: boolean;
    count?: number;
    grouped?: boolean;
    choose: (trigger?: HTMLElement) => void;
  };
  fork?: {
    paths: readonly ForkPath[];
    offsets: readonly number[];
    active?: string;
    onSelect?: (id: string) => void;
  };
  labelBelow?: number;
  loopReturnX?: number;
  lane?: {
    bypassY?: number;
    startX: number;
    endX: number;
    labelX: number;
    anchor: 'source' | 'target';
  };
};
export type ArchitectureEdge = FlowEdge<Presentation, 'architecture'>;

const dashes = {
  solid: 'none',
  dotted: '2 4',
  dashed: '8 4',
  'dash-dot': '8 4 2 4',
};

/** Both endpoint nodes must be resolved from the same scene as the edge. */
export function architectureEdge({
  edge,
  source,
  target,
  dense = false,
}: {
  edge: Edge;
  source: Node;
  target: Node;
  dense?: boolean;
}): ArchitectureEdge {
  const presentation = edgePresentation(edge);
  const flow = edge.kind === 'control-flow';
  return {
    ...architectureConnection(edge.id, source, target, {
      ...presentation,
      hideUntilSelected: dense && flow && edge.qualifier.transitionKind === 'exception',
    }),
    ...(flow && { sourceHandle: edge.sourcePortId, targetHandle: edge.targetPortId }),
  };
}

export function architectureConnection(
  id: string,
  source: Pick<Node, 'id' | 'label'>,
  target: Pick<Node, 'id' | 'label'>,
  data: Presentation,
): ArchitectureEdge {
  return {
    id,
    type: 'architecture',
    source: source.id,
    target: target.id,
    data,
    ariaLabel: `${data.label} from ${source.label} to ${target.label}`,
    className:
      'focus-visible:outline-2! focus-visible:outline-dashed! focus-visible:outline-foreground!',
    markerEnd: {
      type: MarkerType.Arrow,
      color: 'context-stroke',
      width: 16,
      height: 16,
      strokeWidth: 1.25,
    },
    deletable: false,
    reconnectable: false,
  };
}

export const ArchitectureEdge = memo(function ArchitectureEdge(props: EdgeProps<ArchitectureEdge>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const pathsId = useId();
  const { data, markerEnd, selected, sourcePosition } = props;
  if (!data) return null;
  const around = sourcePosition === Position.Right && props.targetPosition === Position.Right;
  const bend =
    data.control &&
    (sourcePosition === Position.Left ||
      sourcePosition === Position.Right ||
      props.targetPosition === Position.Right);
  const { loopReturnX } = data;
  let [path, x, y] =
    around || bend
      ? getSmoothStepPath({
          ...props,
          borderRadius: 10,
          offset:
            loopReturnX === undefined ? (around ? 60 : 16) : Math.abs(props.sourceX - loopReturnX),
        })
      : getBezierPath(props);
  if (loopReturnX !== undefined) {
    // The top run stays clear of the steps even when a nested switch opens.
    x = (loopReturnX + props.targetX) / 2;
    y = props.targetY;
  } else if (data.lane) {
    // Keep the label beside its operation when several links fan out.
    const { startX, endX, labelX, anchor, bypassY } = data.lane;
    const { sourceX, sourceY, targetX, targetY } = props;
    const mid = (startX + endX) / 2;
    const level = bypassY ?? sourceY;
    const start =
      bypassY === undefined
        ? `M ${sourceX},${sourceY}`
        : `M ${sourceX},${sourceY} V ${level + 8} q 0,-8 8,-8`;
    path = `${start} H ${startX} C ${mid},${level} ${mid},${targetY} ${endX},${targetY} H ${targetX}`;
    x = labelX;
    y = anchor === 'source' ? level : targetY;
  }
  if (data.labelBelow !== undefined) {
    x = props.sourceX;
    y = props.sourceY + data.labelBelow;
  }
  const { fork } = data;
  const split =
    fork &&
    ForkLayout.draw(
      { x: props.sourceX, y: props.sourceY },
      { x: props.targetX, y: props.targetY },
      fork.offsets,
      props.targetPosition === Position.Left,
      sourcePosition === Position.Right,
    );
  const suffix =
    split && data.outcome?.count && !data.outcome.grouped
      ? ' · ' + data.outcome.count + ' paths'
      : '';
  const verticalControl =
    data.control && sourcePosition === Position.Bottom && props.targetPosition === Position.Top;
  const horizontal =
    !around &&
    loopReturnX === undefined &&
    !data.lane &&
    (sourcePosition === Position.Left || sourcePosition === Position.Right);
  return (
    <>
      <BaseEdge
        path={split?.trunk ?? path}
        {...(!split && markerEnd && { markerEnd })}
        interactionWidth={12}
        strokeDasharray={dashes[data.pattern]}
        className={
          selected || split
            ? 'stroke-action! stroke-2!'
            : data.shared
              ? 'stroke-action! stroke-[1.25]!'
              : data.control
                ? 'stroke-foreground! stroke-[1.25]!'
                : 'stroke-[color:var(--muted-foreground)]! stroke-1!'
        }
      />
      {split &&
        fork &&
        split.lanes.map((lane, i) => {
          const alternative = fork.paths[i];
          if (!alternative) return null;
          return (
            <BaseEdge
              key={alternative.id}
              path={lane.path}
              {...(markerEnd && { markerEnd })}
              interactionWidth={0}
              className={cn(
                'stroke-action! stroke-2!',
                fork.active && fork.active !== alternative.id && 'opacity-30',
              )}
            />
          );
        })}
      {(!data.hideUntilSelected || selected) && (
        <EdgeLabelRenderer>
          {/* Keep the label and its paths together in the shared portal's tab order. */}
          <div className="contents">
            <span
              aria-hidden={data.outcome ? undefined : true}
              className={cn(
                'nodrag nopan pointer-events-auto absolute flex -translate-x-1/2 cursor-pointer',
                data.outcome && 'rounded-sm bg-background',
                !split && horizontal && data.labelBelow === undefined
                  ? '-mt-2 -translate-y-full'
                  : '-translate-y-1/2',
                !split &&
                  (verticalControl || data.labelBelow !== undefined) &&
                  'ms-2 translate-x-0',
              )}
              style={{ left: split?.label.x ?? x, top: split?.label.y ?? y }}
            >
              {data.outcome ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className={cn(
                    'nokey rounded-sm bg-background text-xs hover:border-action/60 hover:bg-action/10 hover:text-action focus-visible:text-action aria-pressed:bg-action! aria-pressed:text-background!',
                    data.outcome.quiet
                      ? 'h-6 px-1.5 text-foreground'
                      : 'h-7 border-action/60 px-2 font-semibold text-action',
                  )}
                  ref={trigger}
                  aria-label={data.outcome.name + suffix}
                  aria-expanded={data.outcome.count ? !!split : undefined}
                  aria-controls={split ? pathsId : undefined}
                  aria-description={
                    !split && data.outcome.count ? data.outcome.count + ' paths' : undefined
                  }
                  aria-pressed={!!selected || !!data.shared}
                  onClick={(event) => {
                    // The label is portalled, but its click still bubbles to the flow edge.
                    event.stopPropagation();
                    data.outcome?.choose(event.currentTarget);
                  }}
                >
                  {data.label}
                  {suffix}
                  {data.outcome.count &&
                    (split ? (
                      <ChevronUp aria-hidden="true" className="size-3" />
                    ) : (
                      <ChevronDown aria-hidden="true" className="size-3" />
                    ))}
                </Button>
              ) : (
                <EdgeLabel label={data.label} />
              )}
            </span>
            {split && fork && (
              <ol
                id={pathsId}
                aria-label={'Paths for ' + data.label}
                className="nodrag nopan"
                onKeyDownCapture={(e) => {
                  if (e.key === 'Escape') trigger.current?.focus({ preventScroll: true });
                }}
              >
                {fork.paths.map((alternative, i) => {
                  const lane = split.lanes[i];
                  if (!lane) return null;
                  const current = fork.active === alternative.id;
                  return (
                    <li
                      key={alternative.id}
                      className="pointer-events-auto absolute flex -translate-x-1/2 -translate-y-1/2 justify-center"
                      style={{ left: lane.x, top: lane.y, width: lane.width }}
                    >
                      <Tooltip delay={400}>
                        <TooltipTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-description={alternative.description}
                              aria-pressed={current}
                              className={cn(
                                'nokey h-auto min-h-8 max-w-full flex-col gap-0 rounded-sm bg-background px-2 py-1 text-xs leading-4 text-action hover:bg-background hover:ring-1 hover:ring-action aria-pressed:border-action',
                                fork.active && !current && 'text-muted-foreground',
                              )}
                              onClick={(event) => {
                                event.stopPropagation();
                                fork.onSelect?.(alternative.id);
                              }}
                            >
                              <span className="max-w-full truncate font-semibold">
                                {alternative.title}
                              </span>
                              {alternative.detail && (
                                <span className="max-w-full truncate font-normal text-muted-foreground">
                                  {alternative.detail}
                                </span>
                              )}
                            </Button>
                          }
                        />
                        <TooltipContent className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                          {alternative.description}
                        </TooltipContent>
                      </Tooltip>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
