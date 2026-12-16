'use client';

import {
  Background,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewportStore,
  type OnEdgesChange,
} from '@xyflow/react';
import { Layers } from 'lucide-react';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import type { ArchitectureEdge } from '#components/architecture-edge';
import {
  architectureFlowOptions,
  ArchitectureViewportControls,
  type ArchitectureFlowNode,
} from '#components/architecture-flow';
import { nodeFocusBounds } from '#components/architecture-node';
import { Button } from '#components/button';
import { ContextualInspection } from '#components/contextual-inspection';
import { Separator } from '#components/separator';
import {
  canExpand,
  layoutArchitectureMap,
  type ArchitectureMapData,
  type MapAnchor,
  type MapInspection,
  type MapItem,
} from '#lib/architecture-map-layout';
import { cn } from '#lib/utils';

export type {
  ArchitectureMapData,
  MapInspection,
  MapItem,
  MapFlow,
} from '#lib/architecture-map-layout';

type MapProps = Pick<
  ComponentProps<typeof ContextualInspection>,
  'readSource' | 'resolveGitHubLink'
> & {
  readonly title: string;
  readonly data: ArchitectureMapData;
  readonly colorScheme: 'light' | 'dark';
  readonly initialOpen?: readonly string[];
  readonly inspectionFor: (id: string, expanded: ReadonlySet<string>) => MapInspection | undefined;
};

const fit = { maxZoom: 1, padding: { x: '16px', top: '16px', bottom: '72px' } } as const;
function MapCanvas({
  data,
  title,
  colorScheme,
  initialOpen,
  inspectionFor,
  readSource,
  resolveGitHubLink,
}: MapProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(initialOpen));
  const [inspection, setInspection] = useState<{
    id: string;
    trigger: HTMLElement;
    above: boolean;
    onLeft: boolean;
  } | null>(null);
  const [selection, setSelection] = useState<string>();
  const id = useId();
  const surface = useRef<HTMLDivElement>(null);
  const keyboard = useRef(false);
  const width = useViewportStore((s) => s.width);
  const height = useViewportStore((s) => s.height);
  const { getViewport, setViewport, viewportInitialized } = useReactFlow<
    ArchitectureFlowNode,
    ArchitectureEdge
  >();
  const [anchor, setAnchor] = useState<MapAnchor>();
  const initialFocus = useRef(initialOpen?.at(-1));
  const [ready, setReady] = useState(false);

  const narrow = width < 816;
  const graph = useMemo(() => {
    function controls(item: MapItem) {
      const nodeId = item.node.id;
      const flow = open.has(nodeId) ? item.flow : undefined;
      const detail = [
        item.detail,
        flow?.illustration && 'Inferred flow',
        flow?.coverage.status === 'partial' &&
          !flow.illustration &&
          (flow.inventory.length ? 'Partial flow' : 'Flow unavailable'),
        flow?.limitations.some((entry) => entry.subjectKind === 'CallSite') && 'Unresolved calls',
        flow?.inventory.some((edge) => edge.transitionKind === 'exception') && 'Exceptions hidden',
      ]
        .filter(Boolean)
        .join(' · ');
      const inspectable = inspectionFor(nodeId, open);
      return {
        ...(item.label && { label: item.label }),
        ...(detail && { detail }),
        ...(!inspectable && { inspectLabel: 'Select ' + (item.label ?? item.node.label) }),
        onInspect: (trigger: HTMLElement) => {
          const box = trigger.getBoundingClientRect();
          const view = surface.current?.getBoundingClientRect();
          if (view)
            setInspection({
              id: nodeId,
              trigger,
              above: box.top > view.top + view.height / 2,
              onLeft: box.left > view.left + view.width * 0.65,
            });
        },
        ...(canExpand(item) && {
          expansion: {
            expanded: open.has(nodeId),
            onExpandedChange: (expanded: boolean) => {
              setAnchor(layout.anchors.get(nodeId));
              setSelection(undefined);
              const next = new Set(open);
              if (expanded) next.add(nodeId);
              else next.delete(nodeId);
              setOpen(next);
            },
          },
        }),
      };
    }
    const layout = layoutArchitectureMap(data, open, controls, narrow, anchor);
    return layout;
  }, [data, open, inspectionFor, narrow, anchor]);
  const active = inspection && graph.visible.get(inspection.id);
  const binding = active && inspectionFor(active.item.node.id, open);
  useLayoutEffect(() => {
    if (inspection && !active) setInspection(null);
  }, [inspection, active]);
  const nodes = useMemo(
    () =>
      !active
        ? graph.nodes
        : graph.nodes.map((n) => (n.id === active.item.node.id ? { ...n, selected: true } : n)),
    [active, graph],
  );
  const edges = useMemo(
    () => graph.edges.map((e) => (selection === e.id ? { ...e, selected: true } : e)),
    [graph, selection],
  );
  const onEdgesChange = useCallback<OnEdgesChange<ArchitectureEdge>>((changes) => {
    const selected = changes.getByType('select');
    if (selected.length) setSelection(selected.find((s) => s.selected)?.id);
  }, []);

  // Only frame the initial view and explicit resets.
  useLayoutEffect(() => {
    if (ready || !viewportInitialized || !width || !height) return;
    const trigger = initialFocus.current ? graph.visible.get(initialFocus.current) : undefined;
    const focus =
      trigger?.parent?.item.node.kind === 'Loop' && trigger.parent.height * 0.78 <= height - 88
        ? trigger.parent
        : trigger;
    const zoom = Math.min(
      1,
      Math.max(0.75, (width - 32) / graph.width),
      Math.max(0.78, (height - 72) / graph.height),
    );
    let x = (width - graph.width * zoom) / 2;
    let y = (height - 40 - graph.height * zoom) / 2;
    if (!narrow && graph.height * zoom <= height) {
      y = Math.max(Math.min(12, (height - graph.height * zoom) / 2), y);
    }
    if (focus) {
      const right = (focus.x + focus.width) * zoom;
      const bottom = (focus.y + Math.min(focus.height, Math.max(72, (height - 88) / zoom))) * zoom;
      if (focus.item.node.kind === 'Loop' && focus.expanded) y = 16 - focus.y * zoom;
      x = Math.max(12 - focus.x * zoom, Math.min(x, width - 12 - right));
      y = Math.max(16 - focus.y * zoom, Math.min(y, height - 72 - bottom));
    }
    void setViewport({ x, y, zoom });
    setReady(true);
  }, [ready, graph, height, width, viewportInitialized, setViewport, narrow]);

  function revealFocus(target: HTMLElement) {
    if (!keyboard.current || !target.closest('.react-flow__node')) return;
    // A quick Enter can move the chevron to the right as the node widens.
    const box = nodeFocusBounds(target);
    requestAnimationFrame(() => {
      const view = surface.current;
      if (!keyboard.current || !view?.contains(target) || !target.matches(':focus-visible')) return;
      const bounds = view.getBoundingClientRect();
      const dy =
        Math.max(0, bounds.top + 12 - box.top) + Math.min(0, bounds.bottom - 72 - box.bottom);
      const dx =
        Math.max(0, bounds.left + 12 - box.left) + Math.min(0, bounds.right - 12 - box.right);
      if (dx || dy) {
        const { x, y, zoom } = getViewport();
        void setViewport({ x: x + dx, y: y + dy, zoom });
      }
    });
  }
  function closeInspector() {
    setInspection(null);
    inspection?.trigger.focus({ preventScroll: true });
  }
  return (
    <section
      aria-label={title + ' architecture'}
      className="@container relative flex size-full min-h-0 flex-col bg-background"
      onPointerDownCapture={() => {
        keyboard.current = false;
      }}
      onKeyDownCapture={() => {
        keyboard.current = true;
      }}
      onKeyDown={(event) => {
        if (inspection && event.key === 'Escape') {
          event.stopPropagation();
          closeInspector();
        }
      }}
    >
      <header className="flex h-16 shrink-0 items-center gap-3 border-b px-4 sm:gap-6 sm:px-6">
        <h1 className="flex items-center gap-3 font-heading text-lg font-semibold">
          <Layers className="size-5" aria-hidden="true" />
          {title}
        </h1>
        <Separator orientation="vertical" decorative className="h-6 data-vertical:self-center" />
        <span className="text-sm font-semibold">Architecture</span>
        <Button
          variant="ghost"
          className="ms-auto"
          onClick={() => {
            setReady(false);
            initialFocus.current = undefined;
            setAnchor(undefined);
            setOpen(new Set());
            setSelection(undefined);
            setInspection(null);
          }}
        >
          Reset
        </Button>
      </header>
      <div
        ref={surface}
        onFocusCapture={(event) => revealFocus(event.target)}
        className="relative min-h-0 flex-1"
      >
        <ReactFlow<ArchitectureFlowNode, ArchitectureEdge>
          {...architectureFlowOptions}
          id={id}
          className={cn(
            architectureFlowOptions.className,
            String.raw`[&_.react-flow\_\_edgelabel-renderer]:z-10`,
          )}
          forceColorMode={colorScheme}
          nodes={nodes}
          edges={edges}
          onPaneClick={() => setInspection(null)}
          onEdgesChange={onEdgesChange}
          nodesDraggable={false}
          panOnScroll
          zoomOnScroll={false}
          preventScrolling={false}
          selectionKeyCode={null}
          multiSelectionKeyCode={null}
          zoomOnDoubleClick={false}
          minZoom={0.1}
        >
          <Background gap={20} size={1} color="var(--border)" />
          {ready && <ArchitectureViewportControls fitOptions={fit} />}
        </ReactFlow>
      </div>
      {active && binding && (
        <div
          className={cn(
            'absolute inset-x-3 flex max-h-[calc(50%-3.5rem)] justify-center @4xl:inset-x-auto @4xl:top-20 @4xl:bottom-auto @4xl:max-h-[calc(100%-6rem)] @4xl:w-[min(34cqw,28rem)]',
            inspection?.above ? 'top-20' : 'bottom-3',
            inspection?.onLeft ? '@4xl:left-4' : '@4xl:right-4',
          )}
        >
          <ContextualInspection
            target={binding.target}
            heading={active.item.label ?? active.item.node.label}
            open
            focusOnOpen
            onOpenChange={(next) => {
              if (!next) closeInspector();
            }}
            readSource={readSource}
            {...(resolveGitHubLink && { resolveGitHubLink })}
            {...(binding.highlights && { highlights: binding.highlights })}
            {...(binding.invocationResolution && {
              invocationResolution: binding.invocationResolution,
            })}
          />
        </div>
      )}
    </section>
  );
}

export function ArchitectureMap(props: MapProps) {
  return (
    <ReactFlowProvider>
      <MapCanvas {...props} />
    </ReactFlowProvider>
  );
}
