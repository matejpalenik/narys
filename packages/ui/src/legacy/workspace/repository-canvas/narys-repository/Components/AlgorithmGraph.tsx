import { useRepositoryIntl } from '../repository-intl';
import { useCanvasPinch } from '../../../../hooks/use-canvas-pinch';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  getNodesBounds,
  getViewportForBounds,
  MarkerType,
  ReactFlow,
  type Edge,
  type OnNodesChange,
  type ReactFlowInstance,
  type Viewport,
} from '@xyflow/react';
import { expandedRegionPadding } from '../../expandable-flow';
import {
  placeWorkflowCards,
  routeMovedEdge,
  type FlowCardPosition,
  type FlowPoint,
} from '../../flow-node-positions';
import {
  compactControlPointWidth,
  flowCardWidth,
  type FlowState,
  type PostHogFlowDiagram,
} from '../../flow-diagram';
import { CanvasBendEdge } from './CanvasBendEdge';
import { CanvasComponentActions } from './CanvasComponentActions';
import { CanvasHandoffEdge } from './CanvasHandoffEdge';
import { CanvasNode } from './CanvasNode';
import { CanvasRegion } from './CanvasRegion';
import { CanvasToolbar } from './CanvasToolbar';
import type {
  FlowCard,
  FlowChildPreview,
  FlowEdge,
  FlowGraphPresentation,
  FlowNode,
  FlowRegion,
  FlowViewportTarget,
  TransactionBox,
} from './flow-types';
import '../../posthog-purge-review.css';

const nodeTypes = { state: CanvasNode, transaction: CanvasRegion };
const edgeTypes = { bend: CanvasBendEdge, handoff: CanvasHandoffEdge };
const noParents = new Map<string, string>();
const noRegions: readonly FlowRegion[] = [];
const minZoom = 0.25;
const maxZoom = 1.35;

export function AlgorithmGraph({
  anchor,
  diagram,
  actions,
  selected,
  located,
  focused,
  onSelect,
  onFocusNode,
  onPaneClick,
  childPreviews,
  inlineReferences,
  drilldowns,
  regions,
  preserveViewport = false,
  viewportTarget,
  registerViewportReader,
  focusRestoreTarget,
  onFollowHandoff,
  readableOverview = false,
  movableParents,
  dragFromCard = false,
  presentation,
}: {
  readonly diagram: PostHogFlowDiagram;
  readonly selected?: string | undefined;
  readonly onSelect: (state: FlowState) => void;
  readonly anchor?: string | undefined;
  readonly actions?: ReactNode | undefined;
  readonly located?: string | undefined;
  readonly focused?: string | undefined;
  readonly onFocusNode?: ((id: string) => void) | undefined;
  readonly onPaneClick?: (() => void) | undefined;
  readonly childPreviews?: ReadonlyMap<string, readonly FlowChildPreview[]> | undefined;
  readonly inlineReferences?: ReadonlyMap<string, FlowChildPreview> | undefined;
  readonly drilldowns?: ReadonlyMap<string, FlowChildPreview> | undefined;
  readonly regions?: readonly FlowRegion[] | undefined;
  readonly preserveViewport?: boolean | undefined;
  readonly viewportTarget?: FlowViewportTarget | undefined;
  readonly registerViewportReader?: ((getViewport: () => Viewport) => void) | undefined;
  readonly focusRestoreTarget?: RefObject<HTMLElement | null> | undefined;
  readonly onFollowHandoff?: ((id: string) => void) | undefined;
  readonly readableOverview?: boolean | undefined;
  readonly movableParents?: ReadonlyMap<string, string> | undefined;
  readonly dragFromCard?: boolean | undefined;
  readonly presentation?: FlowGraphPresentation | undefined;
}) {
  const { t, term } = useRepositoryIntl();
  const frame = useRef<HTMLElement>(null);
  const pointerFocus = useRef(false);
  const appliedTarget = useRef<typeof viewportTarget>(undefined);
  const [graph, setGraph] = useState<ReactFlowInstance<FlowNode, FlowEdge> | null>(null);
  const [manualOffsets, setManualOffsets] = useState<ReadonlyMap<string, FlowPoint>>(
    () => new Map(),
  );
  useCanvasPinch(frame, dragFromCard && movableParents ? graph : null, minZoom, maxZoom);
  const presentedNodes = useMemo(
    () => (presentation ? { ...nodeTypes, state: presentation.Node } : nodeTypes),
    [presentation],
  );
  const PresentedControls = presentation?.Controls;
  const fitPadding = presentation?.fitPadding ?? 0.1;
  const initGraph = useCallback(
    (instance: ReactFlowInstance<FlowNode, FlowEdge>) => {
      registerViewportReader?.(instance.getViewport);
      setGraph(instance);
    },
    [registerViewportReader],
  );
  const layout = useMemo(() => {
    const rows = new Map<number, number>();
    const extraHeights = new Map<string, number>();
    for (const state of diagram.states) {
      const count = childPreviews?.get(state.id)?.length ?? 0;
      if (count === 0) continue;
      const height = 5 + count * 33;
      extraHeights.set(state.id, height);
      rows.set(state.y, Math.max(rows.get(state.y) ?? 0, height));
    }
    const offset = (y: number) =>
      Array.from(rows).reduce((height, [row, extra]) => height + (row < y ? extra : 0), 0);
    const bounds = {
      ...diagram.bounds,
      height: diagram.bounds.height + offset(diagram.bounds.y + diagram.bounds.height),
    };
    return { extraHeights, offset, bounds };
  }, [diagram, childPreviews]);
  const [initialBounds] = useState(layout.bounds);
  const automaticBounds = preserveViewport ? initialBounds : layout.bounds;
  const showOverview = useCallback(() => {
    if (!graph || !frame.current) return;
    const { x, y, width } = initialBounds;
    const zoom = 0.9;
    const left = Math.max(24, (frame.current.clientWidth - width * zoom) / 2);
    void graph.setViewport({ x: left - x * zoom, y: 56 - y * zoom, zoom });
  }, [graph, initialBounds]);
  useEffect(() => {
    if (!frame.current || !graph) return;
    const observer = new ResizeObserver(() => {
      if (!graph.viewportInitialized) return;
      if (readableOverview) showOverview();
      else void graph.fitBounds(automaticBounds, { padding: fitPadding });
      if (preserveViewport) observer.disconnect();
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [graph, automaticBounds, fitPadding, preserveViewport, readableOverview, showOverview]);
  const baseCards = useMemo(
    () =>
      new Map(
        diagram.states.map((state) => {
          const width =
            state.kind === 'entry'
              ? compactControlPointWidth({
                  title: state.title,
                  kindLabel: term(state.kindLabel ?? 'Entry'),
                })
              : state.kind === 'return' && state.x !== 240
                ? 190
                : flowCardWidth;
          const card: FlowCardPosition = {
            id: state.id,
            x: state.x + (flowCardWidth - width) / 2,
            y: state.y + layout.offset(state.y),
            width,
            height: 56 + (layout.extraHeights.get(state.id) ?? 0),
          };
          return [state.id, card];
        }),
      ),
    [diagram.states, layout, term],
  );
  const attachGroupHeaders = Boolean(dragFromCard && movableParents && onFocusNode);
  const placement = useMemo(
    () =>
      placeWorkflowCards(
        baseCards,
        regions ?? noRegions,
        layout.bounds,
        movableParents ?? noParents,
        manualOffsets,
        attachGroupHeaders,
      ),
    [baseCards, regions, layout.bounds, movableParents, manualOffsets, attachGroupHeaders],
  );
  const fitDiagram = useCallback(() => {
    void graph?.fitBounds(placement.bounds, { padding: fitPadding });
  }, [graph, placement.bounds, fitPadding]);
  const moveTo = useCallback(
    (id: string, position: FlowPoint) => {
      const card = placement.cards.get(id);
      if (!card) return;
      const currentOffset = manualOffsets.get(id);
      const offset = {
        x: position.x - card.x + (currentOffset?.x ?? 0),
        y: position.y - card.y + (currentOffset?.y ?? 0),
      };
      setManualOffsets((current) => {
        const previous = current.get(id);
        if (previous?.x === offset.x && previous.y === offset.y) return current;
        return new Map(current).set(id, offset);
      });
    },
    [manualOffsets, placement.cards],
  );
  const moveCards = useCallback<OnNodesChange<FlowNode>>(
    (changes) => {
      for (const change of changes) {
        if (change.type === 'position' && change.position && placement.cards.has(change.id))
          moveTo(change.id, change.position);
      }
    },
    [moveTo, placement.cards],
  );
  const neighborhood = useMemo(() => {
    if (!focused) return;
    const subjects = new Set([focused]);
    for (const { id } of diagram.states) {
      for (let parent = movableParents?.get(id); parent; parent = movableParents?.get(parent)) {
        if (parent !== focused) continue;
        subjects.add(id);
        break;
      }
    }
    const visible = new Set(subjects);
    for (const { from, to } of diagram.transitions) {
      if (!subjects.has(from) && !subjects.has(to)) continue;
      visible.add(from);
      visible.add(to);
    }
    return { subjects, visible };
  }, [diagram, focused, movableParents]);
  const highlightedRegions = useMemo(() => {
    const activeNode = selected ?? focused;
    const visibleFrames = new Set(placement.regions.map((region) => region.id));
    const activeFrames = new Map<
      string,
      { owner: string; emphasis: NonNullable<TransactionBox['data']['emphasis']> }
    >();
    for (let id = activeNode; id; id = movableParents?.get(id)) {
      const regionId = `expanded-${id}`;
      if (visibleFrames.has(regionId))
        activeFrames.set(regionId, {
          owner: id,
          emphasis: activeFrames.size ? 'ancestor' : 'active',
        });
    }
    return activeFrames;
  }, [selected, focused, placement.regions, movableParents]);
  const nodes = useMemo<FlowNode[]>(() => {
    const cards: FlowCard[] = diagram.states.flatMap((state) => {
      const card = placement.cards.get(state.id);
      if (!card) return [];
      const { x, y, width, height } = card;
      return {
        id: state.id,
        type: 'state',
        position: { x, y },
        width,
        height,
        style: { pointerEvents: 'auto' },
        ...(neighborhood &&
          state.id !== selected &&
          !neighborhood.visible.has(state.id) && { className: 'posthog-flow-dimmed' }),
        draggable: Boolean(movableParents),
        ...(movableParents && !dragFromCard && { dragHandle: '.posthog-flow-drag-handle' }),
        data: {
          state,
          selected: state.id === selected,
          located: state.id === located && state.id !== selected,
          onSelect: () => onSelect(state),
          focused: state.id === focused,
          onFocus: onFocusNode ? () => onFocusNode(state.id) : undefined,
          children: childPreviews?.get(state.id),
          drilldown: drilldowns?.get(state.id),
          reference: inlineReferences?.get(state.id),
          dragFromCard: Boolean(movableParents) && dragFromCard,
          onMove: movableParents
            ? (dx, dy) => moveTo(state.id, { x: x + dx, y: y + dy })
            : undefined,
        },
      };
    });
    const transaction = diagram.transaction;
    const backgrounds: TransactionBox[] = placement.regions.map((region, index) => {
      const highlight = highlightedRegions.get(region.id);
      const owner =
        highlight && !dragFromCard
          ? diagram.states.find((state) => state.id === highlight.owner)
          : undefined;
      return {
        id: region.id,
        type: 'transaction',
        position: { x: region.x, y: region.y },
        width: region.width,
        height: region.height,
        zIndex: -100 + index,
        selectable: false,
        ...(neighborhood && !highlight && { className: 'posthog-flow-dimmed' }),
        style: { pointerEvents: 'none' },
        data: {
          label: owner?.title ?? region.label,
          kind: region.kind,
          emphasis: highlight?.emphasis,
          headerAttached: region.headerAttached,
        },
      };
    });
    if (transaction)
      backgrounds.push({
        id: 'transaction',
        type: 'transaction',
        position: { x: transaction.x, y: transaction.y + layout.offset(transaction.y) },
        width: transaction.width,
        height:
          transaction.height +
          layout.offset(transaction.y + transaction.height) -
          layout.offset(transaction.y),
        zIndex: -1,
        selectable: false,
        style: { pointerEvents: 'none' },
        ...(neighborhood && { className: 'posthog-flow-dimmed' }),
        data: { label: 'One database transaction' },
      });
    return [...backgrounds, ...cards];
  }, [
    diagram,
    onSelect,
    onFocusNode,
    selected,
    located,
    focused,
    childPreviews,
    inlineReferences,
    drilldowns,
    layout,
    placement,
    movableParents,
    dragFromCard,
    moveTo,
    neighborhood,
    highlightedRegions,
  ]);
  useEffect(() => {
    if (
      !viewportTarget ||
      appliedTarget.current === viewportTarget ||
      !graph?.viewportInitialized ||
      !frame.current
    )
      return;
    if ('overview' in viewportTarget) {
      appliedTarget.current = viewportTarget;
      showOverview();
      return;
    }
    if ('fit' in viewportTarget) {
      appliedTarget.current = viewportTarget;
      fitDiagram();
      return;
    }
    if ('viewport' in viewportTarget) {
      appliedTarget.current = viewportTarget;
      void graph.setViewport(viewportTarget.viewport);
      return;
    }
    if (viewportTarget.neighborhood && neighborhood) {
      const bounds = getNodesBounds(nodes.filter((node) => neighborhood.visible.has(node.id)));
      const { clientWidth, clientHeight } = frame.current;
      const compact = Boolean(movableParents) && clientWidth <= 730;
      const zoomLimit = compact ? Math.max(graph.getZoom(), 0.9) : graph.getZoom();
      const fit = getViewportForBounds(bounds, clientWidth, clientHeight, minZoom, zoomLimit, 0.12);
      const card = placement.cards.get(viewportTarget.id);
      const bottomInset = placement.regions.some(({ id }) => id === `expanded-${viewportTarget.id}`)
        ? 0
        : 64;
      // Fitting a wide neighborhood can put the focused card behind the canvas controls.
      const cardVisible =
        !card ||
        (fit.x + card.x * fit.zoom >= 0 &&
          fit.y + card.y * fit.zoom >= 0 &&
          fit.x + (card.x + card.width) * fit.zoom <= clientWidth &&
          fit.y + (card.y + card.height) * fit.zoom <= clientHeight - bottomInset);
      if (cardVisible && (!compact || fit.zoom >= 0.85)) {
        appliedTarget.current = viewportTarget;
        void graph.setViewport(fit);
        return;
      }
    }
    if (viewportTarget.preferOverview) {
      const overview = getViewportForBounds(
        layout.bounds,
        frame.current.clientWidth,
        frame.current.clientHeight,
        0.25,
        1.35,
        0.1,
      );
      if (overview.zoom >= 0.72) {
        appliedTarget.current = viewportTarget;
        void graph.setViewport(overview);
        return;
      }
    }
    const node =
      nodes.find((node) => node.type === 'state' && node.id === viewportTarget.id) ??
      nodes.find((node) => node.type === 'state');
    if (!node) return;
    if (viewportTarget.anchor) {
      const { x, y, viewport } = viewportTarget.anchor;
      void graph.setViewport({
        zoom: viewport.zoom,
        x: viewport.x + (x - node.position.x) * viewport.zoom,
        y: viewport.y + (y - node.position.y) * viewport.zoom,
      });
      appliedTarget.current = viewportTarget;
      return;
    }
    const region = placement.regions.find((region) => region.id === `expanded-${node.id}`);
    const zoom = viewportTarget.keepZoom
      ? graph.getZoom()
      : Math.max(0.9, Math.min(1.2, graph.getZoom()));
    const viewWidth = frame.current.clientWidth / zoom;
    const viewHeight = frame.current.clientHeight / zoom;
    const padding = 20 / zoom;
    const x =
      region && region.width + 2 * padding <= viewWidth
        ? region.x + region.width / 2
        : node.position.x + (node.width ?? 0) / 2;
    const y = region
      ? region.y + Math.min(region.height / 2, viewHeight / 2 - padding)
      : node.position.y + (node.height ?? 0) / 2;
    void graph.setViewport({
      x: frame.current.clientWidth / 2 - x * zoom,
      y: frame.current.clientHeight / 2 - y * zoom,
      zoom,
    });
    appliedTarget.current = viewportTarget;
  }, [
    fitDiagram,
    graph,
    layout.bounds,
    nodes,
    neighborhood,
    placement.cards,
    placement.regions,
    showOverview,
    viewportTarget,
    movableParents,
  ]);
  const edges = useMemo<FlowEdge[]>(() => {
    const frames = new Map(placement.regions.map((region) => [region.id, region]));
    return diagram.transitions.map((edge) => {
      const transition = routeMovedEdge(edge, baseCards, placement.cards);
      const loop = transition.route === 'loop';
      const skip = transition.route === 'skip';
      const sideExit = transition.route === 'side';
      const merge = transition.route === 'merge';
      const straight = Boolean(transition.straight);
      const forward = transition.forward;
      const fromFrame = forward && frames.get(`expanded-${transition.from}`);
      const toFrame = forward && frames.get(`expanded-${transition.to}`);
      const targetPoint =
        toFrame && transition.headerEndpoint !== 'target'
          ? {
              x: toFrame.x + expandedRegionPadding.inline + 150,
              y: toFrame.y,
            }
          : undefined;
      const entersFromHeader = transition.headerEndpoint === 'source';
      const entryCard = entersFromHeader ? placement.cards.get(transition.to) : undefined;
      const sourceCard = placement.cards.get(transition.from);
      const departure =
        transition.visibleDeparture && placement.cards.get(transition.visibleDeparture);
      const frameBottom = fromFrame ? fromFrame.y + fromFrame.height : 0;
      const departureBottom = departure ? departure.y + departure.height : 0;
      const directDeparture =
        fromFrame &&
        departure &&
        straight &&
        !transition.headerEndpoint &&
        frameBottom >= departureBottom &&
        frameBottom - departureBottom <= expandedRegionPadding.bottom &&
        Math.abs(
          departure.x +
            departure.width / 2 -
            (fromFrame.x + expandedRegionPadding.inline + flowCardWidth / 2),
        ) < 1;
      const sourcePoint = directDeparture
        ? { x: departure.x + departure.width / 2, y: departureBottom }
        : fromFrame
          ? {
              x: entryCard
                ? (targetPoint?.x ?? entryCard.x + entryCard.width / 2)
                : fromFrame.x + expandedRegionPadding.inline + flowCardWidth / 2,
              y:
                entersFromHeader && sourceCard
                  ? sourceCard.y + sourceCard.height
                  : transition.headerEndpoint === 'target'
                    ? fromFrame.y
                    : frameBottom,
            }
          : undefined;
      const crossing = transition.across;
      const handoff = onFollowHandoff ? transition.handoff : undefined;
      const dimmed = Boolean(
        neighborhood &&
        !neighborhood.subjects.has(transition.from) &&
        !neighborhood.subjects.has(transition.to),
      );
      const color =
        loop || handoff || edge.across || transition.relationship
          ? 'var(--scheme-action)'
          : 'var(--edge)';
      const label = transition.label && term(transition.label);
      const from =
        diagram.states.find((state) => state.id === transition.from)?.title ?? transition.from;
      const to = diagram.states.find((state) => state.id === transition.to)?.title ?? transition.to;
      const common: Edge = {
        id: transition.handoff?.id ?? `${transition.from}-${transition.to}`,
        source: transition.from,
        target: transition.to,
        sourceHandle:
          transition.headerEndpoint === 'source'
            ? 'bottom'
            : transition.headerEndpoint === 'target' && straight
              ? 'top-out'
              : crossing
                ? `cross-${crossing}`
                : loop
                  ? 'left'
                  : skip || sideExit
                    ? 'right'
                    : 'bottom',
        targetHandle:
          transition.headerEndpoint === 'target'
            ? 'bottom-in'
            : crossing
              ? `cross-${crossing === 'right' ? 'left' : 'right'}-in`
              : loop || sideExit
                ? 'left-in'
                : skip || merge
                  ? 'right-in'
                  : 'top',
        ...(label && { label }),
        ariaLabel: label
          ? t('graphLinkedEdge', { from, to, relation: label })
          : t('graphEdge', { from, to }),
        selectable: false,
        ...(dimmed && { className: 'posthog-flow-dimmed' }),
        style: {
          stroke: color,
          strokeWidth: loop ? 2.2 : 1.5,
          strokeDasharray: transition.relationship ? '6 4' : undefined,
        },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 17, height: 17 },
        labelStyle: { fill: 'var(--scheme-ink)', fontSize: 12 },
        labelBgPadding: [5, 3],
        labelBgStyle: { fill: 'var(--scheme-paper)', fillOpacity: 1 },
      };
      if (handoff && onFollowHandoff && !handoff.inspectEvidence)
        return {
          ...common,
          type: 'handoff',
          data: {
            ...handoff,
            onFollow: onFollowHandoff,
            relationship: transition.relationship,
            lane: transition.relationship ? transition.lane : undefined,
            dimmed,
          },
        };
      return loop || skip || merge || crossing || straight || forward
        ? {
            ...common,
            type: 'bend',
            data: {
              lane: transition.lane ?? (loop ? 74 : 613),
              loop,
              crossing: Boolean(edge.across),
              straight,
              forward,
              quietLabel: transition.quietLabel,
              sourcePoint,
              targetPoint,
              headerEndpoint: transition.headerEndpoint,
              dimmed,
              ...(handoff?.inspectEvidence &&
                onFollowHandoff && {
                  inspection: {
                    id: handoff.id,
                    action: handoff.action,
                    onInspect: onFollowHandoff,
                  },
                }),
            },
          }
        : { ...common, type: 'smoothstep' };
    });
  }, [diagram, onFollowHandoff, baseCards, placement, neighborhood, t, term]);
  function revealFocusedControl(event: FocusEvent<HTMLElement>) {
    const control = event.target;
    if (pointerFocus.current || control === focusRestoreTarget?.current) return;
    if (
      !graph ||
      !frame.current ||
      !control.matches(':focus-visible') ||
      !control.closest('.react-flow__node')
    )
      return;
    const { top, right, bottom, left } = control.getBoundingClientRect();
    const viewport = frame.current.getBoundingClientRect();
    const inset = 4;
    const dx =
      left < viewport.left + inset
        ? viewport.left + inset - left
        : right > viewport.right - inset
          ? viewport.right - inset - right
          : 0;
    const dy =
      top < viewport.top + inset
        ? viewport.top + inset - top
        : bottom > viewport.bottom - inset
          ? viewport.bottom - inset - bottom
          : 0;
    if (!dx && !dy) return;
    const { x, y, zoom } = graph.getViewport();
    void graph.setViewport({ x: x + dx, y: y + dy, zoom });
  }

  const focusedCard =
    focused && nodes.find((node): node is FlowCard => node.type === 'state' && node.id === focused);
  return (
    <section
      ref={frame}
      id={anchor}
      tabIndex={anchor ? -1 : undefined}
      className="posthog-flow"
      onPointerDownCapture={() => {
        pointerFocus.current = true;
      }}
      onPointerUpCapture={() => {
        requestAnimationFrame(() => {
          pointerFocus.current = false;
        });
      }}
      onPointerCancelCapture={() => {
        pointerFocus.current = false;
      }}
      onKeyDownCapture={() => {
        pointerFocus.current = false;
      }}
      onFocusCapture={revealFocusedControl}
      aria-label={t('canvasFlow')}
    >
      <ReactFlow<FlowNode, FlowEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={presentedNodes}
        edgeTypes={edgeTypes}
        aria-label={t('canvasGraph', { title: diagram.title })}
        ariaLabelConfig={{
          'node.a11yDescription.default': t('graphNodeInstructions'),
          'node.a11yDescription.keyboardDisabled': t('graphNodeInstructions'),
          'edge.a11yDescription.default': t('graphEdgeInstructions'),
          'handle.ariaLabel': t('graphHandle'),
        }}
        onInit={initGraph}
        {...(movableParents && { onNodesChange: moveCards })}
        {...(onPaneClick && { onPaneClick })}
        minZoom={minZoom}
        maxZoom={maxZoom}
        nodesConnectable={false}
        nodesDraggable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        zoomOnDoubleClick={false}
        autoPanOnNodeDrag={false}
        {...(dragFromCard && { nodeDragThreshold: 5 })}
        proOptions={{ hideAttribution: true }}
      >
        {focusedCard && movableParents && <CanvasComponentActions card={focusedCard.data} />}
        {PresentedControls ? (
          <PresentedControls onFit={fitDiagram} />
        ) : (
          <CanvasToolbar onFit={fitDiagram} />
        )}
      </ReactFlow>
      {actions && <div className="posthog-flow-actions">{actions}</div>}
    </section>
  );
}
