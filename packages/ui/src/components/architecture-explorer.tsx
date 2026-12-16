'use client';

import type { Node, RelationEdge } from '@narys/projection/model';
import {
  Background,
  ReactFlow,
  type Viewport,
  type ReactFlowInstance,
  type OnNodesChange,
  type OnEdgesChange,
} from '@xyflow/react';
import { ArrowLeft, ArrowRight, ChevronsDown, Focus } from 'lucide-react';
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import { type ArchitectureEdge } from '#components/architecture-edge';
import {
  architectureFlowOptions,
  ArchitectureViewportControls,
  type ArchitectureFlowNode,
} from '#components/architecture-flow';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '#components/breadcrumb';
import { Button } from '#components/button';
import { ContextualInspection } from '#components/contextual-inspection';
import { layoutArchitecturePath } from '#lib/architecture-path';
import { cn } from '#lib/utils';

type Inspector = ComponentProps<typeof ContextualInspection>;
export type ExplorationStep = {
  readonly sceneId: string;
  readonly totalNodes: number;
  readonly nodes: readonly Node[];
  readonly edges: readonly RelationEdge[];
  readonly focusId: string;
  readonly collapses: readonly { nodeId: string; label: string; destination: string }[];
  readonly action?: {
    readonly label: string;
    readonly treatment: 'inline' | 'reproject';
    readonly destination: string;
  };
  readonly inspection?: Pick<Inspector, 'target' | 'highlights' | 'invocationResolution'>;
};

type ExplorerProps = Pick<Inspector, 'readSource' | 'resolveGitHubLink'> & {
  readonly rootLabel: string;
  readonly steps: readonly ExplorationStep[];
  readonly initialSceneId?: string;
  readonly initialInspectionOpen?: boolean;
  readonly colorScheme: 'light' | 'dark';
};

type Camera = { width: number; height: number; viewport: Viewport };
type Visit = {
  index: number;
  selection: string | null;
  inspect: boolean;
  camera?: Camera;
  inspectionCamera?: Camera;
};

const fitOptions = { maxZoom: 1, padding: { x: '16px', top: '16px', bottom: '72px' } } as const;
const compactFit = { maxZoom: 1, padding: { x: '16px', top: '16px', bottom: '128px' } } as const;

function trail(steps: readonly ExplorationStep[], index: number, rootLabel: string) {
  const links = [{ label: rootLabel, index: 0 }];
  for (let i = 0; i < index; i++) {
    const step = steps[i];
    if (step?.action?.treatment === 'reproject') {
      const focus = step.nodes.find((n) => n.id === step.focusId);
      if (focus) links.push({ label: focus.label, index: i + 1 });
    } else {
      const current = links.at(-1);
      if (current) current.index = i + 1;
    }
  }
  return links;
}

export function ArchitectureExplorer({
  steps,
  rootLabel,
  initialSceneId,
  initialInspectionOpen = false,
  colorScheme,
  ...reader
}: ExplorerProps) {
  const [visit, setVisit] = useState<Visit>(() => {
    const index = initialSceneId ? steps.findIndex((s) => s.sceneId === initialSceneId) : 0;
    return { index, selection: steps[index]?.focusId ?? null, inspect: initialInspectionOpen };
  });
  const { index, selection, inspect } = visit;
  const step = steps[index];
  const history = useRef(new Map<number, Visit>());
  const graph = useRef<ReactFlowInstance<ArchitectureFlowNode, ArchitectureEdge> | null>(null);
  const heading = useRef<HTMLElement>(null);
  const id = useId();
  const surface = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // Measure navigation and inspector changes before accepting a new zoom.
  // Waiting for the resize observer leaves the old viewport controls active.
  useLayoutEffect(() => {
    const el = surface.current;
    if (!el) return;
    const measure = () => {
      const width = el.clientWidth,
        height = el.clientHeight;
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [step, inspect]);
  const layout = useMemo(
    () => (step && size.width ? layoutArchitecturePath(step, size.width, size.height) : null),
    [step, size],
  );
  // React Flow measures its nodes during the first resize delivery. Mount the
  // floating controls after that pass so they cannot resize the same preview.
  const [ready, setReady] = useState('');
  const graphKey = step?.sceneId + ':' + size.width + ':' + size.height;
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setReady(graphKey));
    });
    return () => cancelAnimationFrame(frame);
  }, [graphKey]);
  const nodes = useMemo(
    () => layout?.nodes.map((n) => ({ ...n, selected: n.id === selection })),
    [layout, selection],
  );
  const edges = useMemo(
    () => layout?.edges.map((e) => ({ ...e, selected: e.id === selection })),
    [layout, selection],
  );
  const changeSelection = useCallback((updates: readonly { id: string; selected: boolean }[]) => {
    if (!updates.length) return;
    const selected = updates.find((u) => u.selected);
    setVisit((prev) => {
      if (!selected && !updates.some((u) => u.id === prev.selection)) return prev;
      return { ...prev, selection: selected?.id ?? null, inspect: false };
    });
  }, []);
  const onNodesChange = useCallback<OnNodesChange<ArchitectureFlowNode>>(
    (changes) => changeSelection(changes.getByType('select')),
    [changeSelection],
  );
  const onEdgesChange = useCallback<OnEdgesChange<ArchitectureEdge>>(
    (changes) => changeSelection(changes.getByType('select')),
    [changeSelection],
  );

  const focus = step?.nodes.find((n) => n.id === step.focusId);
  if (!step || !focus) return null;
  const active = selection === step.focusId;
  const collapse = step.collapses.find((action) => action.nodeId === selection);
  const source = step.inspection;
  const target = source?.target;
  const canInspect =
    active &&
    target?.request.sceneId === step.sceneId &&
    target.node.id === focus.id &&
    focus.identity === 'primary' &&
    target.node.primaryId === focus.primaryId;
  const open = canInspect && inspect;
  const links = trail(steps, index, rootLabel);
  const forward = step.action?.destination === steps[index + 1]?.sceneId ? step.action : undefined;
  const fit = size.width < 688 && !open ? compactFit : fitOptions;
  const camera = open ? visit.inspectionCamera : visit.camera;
  const restore =
    camera && camera.width === size.width && camera.height === size.height
      ? camera.viewport
      : undefined;

  function remember(): Visit {
    if (!graph.current) return visit;
    const position = { ...size, viewport: graph.current.getViewport() };
    return open ? { ...visit, inspectionCamera: position } : { ...visit, camera: position };
  }

  function navigate(to: number) {
    const destination = steps[to];
    if (!destination) return;
    if (to > index) history.current.set(index, remember());
    const saved = to < index ? history.current.get(to) : undefined;
    for (const key of history.current.keys()) if (key >= to) history.current.delete(key);
    setVisit(saved ?? { index: to, selection: destination.focusId, inspect: false });
    heading.current?.focus({ preventScroll: true });
  }
  return (
    <section
      aria-label="Architecture exploration"
      className="@container flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground"
    >
      <header
        ref={heading}
        tabIndex={-1}
        className="flex min-h-[57px] flex-wrap items-center justify-between gap-2 border-b px-4 py-3 outline-none"
      >
        <div className="flex min-w-0 items-center gap-2">
          {index > 0 && (
            <Button
              size="icon"
              variant="outline"
              aria-label="Back"
              title="Back"
              onClick={() => navigate(index - 1)}
            >
              <ArrowLeft aria-hidden="true" className="rtl:rotate-180" />
            </Button>
          )}
          <Breadcrumb aria-label="Architecture path">
            <BreadcrumbList className="gap-1 sm:gap-1">
              {links.map((link, i) => (
                <Fragment key={link.index}>
                  {i > 0 && <BreadcrumbSeparator className="rtl:rotate-180" />}
                  <BreadcrumbItem>
                    {i === links.length - 1 ? (
                      <BreadcrumbPage className="font-heading text-sm font-semibold [overflow-wrap:anywhere]">
                        {link.label}
                      </BreadcrumbPage>
                    ) : (
                      <Button variant="ghost" size="sm" onClick={() => navigate(link.index)}>
                        {link.label}
                      </Button>
                    )}
                  </BreadcrumbItem>
                </Fragment>
              ))}
            </BreadcrumbList>
          </Breadcrumb>
        </div>
        <p
          aria-live="polite"
          aria-atomic="true"
          className="font-mono text-xs text-muted-foreground"
        >
          <span className="sr-only">{focus.label}. Showing </span>
          {step.nodes.length} of {step.totalNodes} nodes
        </p>
      </header>
      <div className="relative min-h-0 flex-1">
        <div
          ref={surface}
          className={cn(
            'absolute inset-0',
            open && 'bottom-[38%] @min-[864px]:end-120 @min-[864px]:bottom-0',
          )}
        >
          {nodes && edges && size.height > 0 && (
            <ReactFlow<ArchitectureFlowNode, ArchitectureEdge>
              key={graphKey}
              id={id}
              {...architectureFlowOptions}
              width={size.width}
              height={size.height}
              forceColorMode={colorScheme}
              nodes={nodes}
              edges={edges}
              onInit={(instance) => {
                graph.current = instance;
              }}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              nodesDraggable={false}
              zoomOnScroll={false}
              preventScrolling={false}
              multiSelectionKeyCode={null}
              selectionKeyCode={null}
              zoomOnDoubleClick={false}
              {...(restore ? { defaultViewport: restore } : { fitView: true, fitViewOptions: fit })}
            >
              <Background gap={20} size={1} color="var(--border)" />
              {ready === graphKey && <ArchitectureViewportControls fitOptions={fit} />}
            </ReactFlow>
          )}
        </div>
        <div
          className={cn(
            'pointer-events-none absolute inset-x-4 bottom-20 flex flex-wrap items-center justify-end gap-2 *:pointer-events-auto @min-[688px]:bottom-5 @min-[688px]:start-auto',
            open &&
              'inset-x-0 bottom-2 h-[calc(38%-0.5rem)] flex-col flex-nowrap justify-start [&>*:first-child]:min-h-0 @min-[688px]:start-0 @min-[688px]:bottom-2 @min-[864px]:start-auto @min-[864px]:end-4 @min-[864px]:inset-y-4 @min-[864px]:h-auto @min-[864px]:w-md',
          )}
        >
          {ready && canInspect && (
            <ContextualInspection
              {...source}
              {...reader}
              target={target}
              open={open}
              onOpenChange={(inspect) => setVisit({ ...remember(), inspect })}
            />
          )}
          {collapse ? (
            <Button
              variant="outline"
              aria-expanded="true"
              onClick={() => navigate(steps.findIndex((s) => s.sceneId === collapse.destination))}
            >
              {collapse.label}
            </Button>
          ) : !active ? (
            <Button
              variant="outline"
              onClick={() => setVisit((prev) => ({ ...prev, selection: focus.id }))}
            >
              <Focus aria-hidden="true" />
              Select {focus.label}
            </Button>
          ) : (
            forward && (
              <Button
                className="h-auto min-h-8 max-w-full py-1 whitespace-normal"
                onClick={() => navigate(index + 1)}
              >
                {forward.label}
                {forward.treatment === 'inline' ? (
                  <ChevronsDown aria-hidden="true" />
                ) : (
                  <ArrowRight aria-hidden="true" className="rtl:rotate-180" />
                )}
              </Button>
            )
          )}
        </div>
      </div>
    </section>
  );
}
