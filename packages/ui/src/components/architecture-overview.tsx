'use client';

import type {
  OverviewEntry,
  OverviewPage,
  OverviewQuery,
  OverviewScope,
} from '@narys/projection/overview-model';
import { Background, ReactFlow, type Viewport, type ReactFlowInstance } from '@xyflow/react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  FileCode2,
  GitCommitHorizontal,
  Info,
  Layers,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  architectureFitOptions,
  architectureFlowOptions,
  ArchitectureViewportControls,
  type ArchitectureFlowNode,
} from '#components/architecture-flow';
import type { ArchitectureEdge } from '#components/architecture-edge';
import { nodeClassification } from '#components/architecture-node';
import { Button } from '#components/button';
import { Spinner } from '#components/spinner';
import { OverviewLayout } from '#lib/overview-layout';

export type OverviewRequest = Pick<OverviewQuery, 'scope' | 'cursor'> &
  Partial<Pick<OverviewQuery, 'snapshotId'>>;
export type ReadOverview = (query: OverviewRequest, signal: AbortSignal) => Promise<OverviewPage>;

type Frame = {
  request: OverviewRequest;
  selection: string | null;
  viewport?: Viewport | undefined;
  page: number;
};
const start: Frame = { request: { scope: { kind: 'overview' } }, selection: null, page: 1 };
const titles = {
  overview: 'Architecture overview',
  modules: 'Source modules',
  structure: 'Structure',
  capabilities: 'Operations',
  implementations: 'Implementations',
  participants: 'Shared participants',
  dependencies: 'Dependencies',
  references: 'Module references',
};
const limitations = {
  'partial-coverage': 'Partial analysis',
  'missing-evidence': 'Some evidence unavailable',
  'context-excluded': 'Some results require another context',
  'unresolved-reference': 'Some references unresolved',
  'off-page': 'Some relationships outside this view',
};

function Inspector({
  entry,
  page,
  open,
  dismiss,
}: {
  entry: OverviewEntry;
  page: OverviewPage;
  open: (scope: OverviewScope) => void;
  dismiss: () => void;
}) {
  const { node, recordId, locations } = entry;
  const [kind, Icon] = nodeClassification(node);
  const links = page.edges.filter((e) => e.sourceNodeId === node.id || e.targetNodeId === node.id);
  const destinations = entry.destinations.filter(
    (a) => a.kind !== page.scope.kind || page.anchor?.recordId !== recordId,
  );
  return (
    <aside
      aria-label="Selection"
      className="flex min-h-0 w-full flex-col gap-4 overflow-auto border-t bg-background p-5 text-sm @min-[880px]:w-88 @min-[880px]:shrink-0 @min-[880px]:border-s @min-[880px]:border-t-0"
    >
      <div>
        <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
          <Icon aria-hidden="true" className="size-4" />
          {node.recordKind === 'System' ? 'System' : kind}
          <Button
            className="ms-auto"
            size="icon-sm"
            variant="ghost"
            aria-label="Close inspector"
            onClick={dismiss}
          >
            <X />
          </Button>
        </div>
        <h2 className="font-heading text-base font-semibold [overflow-wrap:anywhere]">
          {node.label}
        </h2>
        {entry.interpreted && <p className="mt-1 text-xs text-muted-foreground">Inferred name</p>}
      </div>
      {destinations.length > 0 && (
        <section className="border-t pt-3">
          <h3 className="mb-2 font-semibold">Explore</h3>
          {destinations.map((a) => (
            <Button
              key={a.kind}
              className="flex w-full justify-between px-1 text-sm text-action"
              variant="ghost"
              onClick={() => open(a)}
            >
              View{' '}
              {a.kind === 'structure' && node.recordKind === 'SourceModule'
                ? 'declarations'
                : titles[a.kind].toLowerCase()}
              <ChevronRight />
            </Button>
          ))}
        </section>
      )}
      {links.length > 0 && (
        <section className="border-t pt-3">
          <h3 className="mb-2 font-semibold">Connections on this page</h3>
          {links.map((link) => {
            const outgoing = link.sourceNodeId === node.id;
            const otherId = outgoing ? link.targetNodeId : link.sourceNodeId;
            const other =
              page.anchor?.node.id === otherId
                ? page.anchor
                : page.entries.find((e) => e.node.id === otherId);
            const sources = link.contributions.flatMap(({ witness }) => {
              const id =
                witness.kind === 'association'
                  ? witness.associationId
                  : witness.kind === 'qualified'
                    ? witness.recordId
                    : undefined;
              return id ? (page.relationshipSources[id] ?? []) : [];
            });
            const terms: Record<string, string> = {
              capability: outgoing ? 'Exposes' : 'Exposed by',
              dependency: outgoing ? 'Depends on' : 'Used by',
              implementation: outgoing ? 'Implemented by' : 'Implements',
              'module-reference': outgoing ? 'References' : 'Referenced by',
            };
            const relation = terms[link.family] ?? link.family;
            const unique = new Map(sources.map((loc) => [loc.id, loc]));
            return (
              <div key={link.id} className="mb-3 flex items-start gap-2 text-xs">
                {outgoing ? (
                  <ArrowRight className="size-4 shrink-0" aria-label="Outgoing" />
                ) : (
                  <ArrowLeft className="size-4 shrink-0" aria-label="Incoming" />
                )}
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="block text-muted-foreground">{relation}</span>
                  <span className="font-medium">{other?.node.label}</span>
                  {[...unique.values()].map((loc) => (
                    <span key={loc.id} className="block font-mono text-muted-foreground">
                      {loc.path}:{loc.startLine}
                      {loc.endLine !== loc.startLine ? '–' + loc.endLine : ''}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      )}
      <section className="border-t pt-3">
        <h3 className="mb-3 flex items-center gap-2 font-semibold">
          <FileCode2 className="size-4" aria-hidden="true" />
          Source locations
        </h3>
        {locations.map((loc) => (
          <div key={loc.id} className="mb-3 font-mono text-xs [overflow-wrap:anywhere]">
            {loc.path}
            <span className="mt-1 block font-sans text-muted-foreground">
              {loc.startLine === loc.endLine
                ? 'Line ' + loc.startLine
                : 'Lines ' + loc.startLine + '–' + loc.endLine}
            </span>
          </div>
        ))}
      </section>
      {!!entry.gapIds.length && (
        <section className="border-t pt-3">
          <h3 className="font-semibold">
            Analysis gaps{' '}
            <span className="font-normal text-muted-foreground">{entry.gapIds.length}</span>
          </h3>
          {entry.gapReasons.map((reason) => (
            <p key={reason} className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {reason}
            </p>
          ))}
        </section>
      )}
    </aside>
  );
}

export function ArchitectureOverviewCanvas({
  read,
  colorScheme,
  selector,
  actions,
}: {
  read: ReadOverview;
  colorScheme: 'light' | 'dark';
  selector?: ReactNode;
  actions?: ReactNode;
}) {
  const [frame, setFrame] = useState(start);
  const [history, setHistory] = useState<Frame[]>([]);
  const [selection, setSelection] = useState<string | null>(null);
  const [result, setResult] = useState<OverviewPage | 'error' | 'loading'>('loading');
  const graph = useRef<ReactFlowInstance<ArchitectureFlowNode, ArchitectureEdge> | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const id = useId();
  const surface = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // Reserve the inspector column before first fit. Opening it must leave the camera in place.
  const sideBySide = width >= 880;
  const available = sideBySide ? width - 352 : width;
  const columns = Math.max(1, Math.min(3, Math.floor(available / 320)));
  const fit = useMemo(
    () => ({
      ...architectureFitOptions,
      maxZoom: 1,
      padding: {
        ...architectureFitOptions.padding,
        ...(sideBySide && { right: '368px' as const }),
      },
    }),
    [sideBySide],
  );
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const { request } = frame;
      let page = await read(request, signal);
      signal.throwIfAborted();
      if (request.snapshotId && request.snapshotId !== page.snapshotId)
        throw Error('Stale snapshot');
      if (
        page.scope.kind !== request.scope.kind &&
        !(request.scope.kind === 'overview' && page.scope.kind === 'modules')
      )
        throw Error('Stale scope');
      if (
        ('anchorId' in request.scope ? request.scope.anchorId : undefined) !== page.anchor?.recordId
      )
        throw Error('Stale anchor');
      const [only] = page.entries;
      if (
        !request.snapshotId &&
        page.scope.kind === 'overview' &&
        page.entries.length === 1 &&
        !page.nextCursor &&
        only?.node.recordKind === 'Application'
      ) {
        const operations = await read(
          { snapshotId: page.snapshotId, scope: { kind: 'capabilities', anchorId: only.recordId } },
          signal,
        );
        signal.throwIfAborted();
        if (
          operations.snapshotId !== page.snapshotId ||
          operations.scope.kind !== 'capabilities' ||
          operations.anchor?.recordId !== only.recordId
        )
          throw Error('Stale scope');
        if (operations.entries.length) page = operations;
      }
      setResult(page);
    }
    void load().catch(() => {
      if (!signal.aborted) setResult('error');
    });
    return () => controller.abort();
  }, [read, frame]);
  const inspect = useCallback((selected: string, button: HTMLElement) => {
    trigger.current = button;
    setSelection(selected);
  }, []);
  const page = typeof result === 'object' ? result : null;
  const layout = useMemo(
    () => (page ? OverviewLayout.build(page, selection, inspect, columns) : null),
    [page, selection, inspect, columns],
  );
  const selected =
    page?.anchor?.node.id === selection
      ? page.anchor
      : page?.entries.find((e) => e.node.id === selection);
  const visit = (next: Frame) => {
    graph.current = null;
    setSelection(next.selection);
    setResult('loading');
    setFrame(next);
  };
  const open = (scope: OverviewScope, cursor?: string) => {
    if (!page) return;
    const currentRequest = {
      ...frame.request,
      scope:
        frame.request.scope.kind === 'overview' && page.scope.kind === 'capabilities'
          ? page.scope
          : frame.request.scope,
      snapshotId: page.snapshotId,
    };
    setHistory((previous) => [
      ...previous,
      { ...frame, selection, request: currentRequest, viewport: graph.current?.getViewport() },
    ]);
    visit({
      request: {
        snapshotId: page.snapshotId,
        scope: cursor ? currentRequest.scope : scope,
        ...(cursor && { cursor }),
      },
      selection: null,
      page: cursor ? frame.page + 1 : 1,
    });
  };
  const back = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory(history.slice(0, -1));
    visit(previous);
  };
  const dismiss = () => {
    setSelection(null);
    trigger.current?.focus({ preventScroll: true });
  };
  return (
    <section
      ref={surface}
      aria-label="Repository architecture"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && selection) dismiss();
      }}
      className="@container flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground"
    >
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 @min-[640px]:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Layers aria-hidden="true" className="size-5 shrink-0" />
          {selector ?? (
            <span className="truncate font-heading font-semibold">{page?.repository}</span>
          )}
        </div>
        {page && (
          <span
            className="flex items-center gap-1 font-mono text-xs text-muted-foreground"
            title={page.revision}
          >
            <GitCommitHorizontal aria-hidden="true" className="size-4" />
            {page.revision.slice(0, 8)}
          </span>
        )}
        {page && (
          <div className="flex items-center gap-1 @min-[640px]:ms-auto">
            {(['overview', 'modules'] as const).map((kind) => (
              <Button
                key={kind}
                aria-pressed={kind === page.scope.kind}
                variant={kind === page.scope.kind ? 'secondary' : 'ghost'}
                onClick={() => open({ kind })}
              >
                {kind === 'overview' ? 'Overview' : 'Modules'}
              </Button>
            ))}
          </div>
        )}
        {actions}
      </header>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 px-4 py-3 @min-[640px]:px-6">
          {history.length > 0 && (
            <Button aria-label="Back" size="icon" variant="ghost" onClick={back}>
              <ArrowLeft />
            </Button>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="font-heading text-base font-semibold [overflow-wrap:anywhere]">
              {page ? titles[page.scope.kind] : 'Architecture overview'}
            </h1>
            {page && (
              <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {page.anchor
                  ? page.repository + ' / ' + page.anchor.node.label
                  : page.scope.kind === 'modules' && frame.request.scope.kind === 'overview'
                    ? 'No application or component boundary established. Explore the source modules.'
                    : page.repository}
              </p>
            )}
          </div>
          {page && (page.nextCursor || frame.page > 1) && (
            <div className="flex items-center gap-1 text-xs">
              <span className="text-muted-foreground">Page {frame.page}</span>
              <Button
                variant="outline"
                aria-label="Next page"
                size="icon"
                disabled={!page.nextCursor}
                onClick={() => open(frame.request.scope, page.nextCursor)}
              >
                <ArrowRight />
              </Button>
            </div>
          )}
        </div>
        <div className="flex min-h-0 flex-1 flex-col @min-[880px]:flex-row">
          <div className="relative min-h-0 min-w-0 flex-1">
            {width > 0 && layout && layout.nodes.length > 0 ? (
              <ReactFlow<ArchitectureFlowNode, ArchitectureEdge>
                {...architectureFlowOptions}
                id={id}
                key={page?.pageId}
                nodes={layout.nodes}
                edges={layout.edges}
                forceColorMode={colorScheme}
                nodesDraggable={false}
                zoomOnDoubleClick={false}
                minZoom={0.15}
                maxZoom={1.75}
                onPaneClick={() => setSelection(null)}
                onInit={(instance) => {
                  graph.current = instance;
                }}
                {...(frame.viewport
                  ? { defaultViewport: frame.viewport }
                  : { fitView: true, fitViewOptions: fit })}
              >
                <Background gap={20} size={1} color="var(--border)" />
                <ArchitectureViewportControls
                  fitOptions={selected ? { ...architectureFitOptions, maxZoom: 1 } : fit}
                />
              </ReactFlow>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
                {result === 'loading' ? (
                  <span role="status" className="flex gap-2">
                    <Spinner />
                    Reading snapshot…
                  </span>
                ) : result === 'error' ? (
                  <>
                    <p role="alert">This view is unavailable for the selected snapshot.</p>
                    <Button variant="outline" onClick={() => visit({ ...frame })}>
                      Retry
                    </Button>
                  </>
                ) : page?.unresolvedReferences.length ? (
                  <p role="status">No resolved targets on this page.</p>
                ) : (
                  <p role="status">
                    No supported{' '}
                    {page?.scope.kind === 'overview'
                      ? 'boundaries'
                      : page && titles[page.scope.kind].toLowerCase()}{' '}
                    on this page.
                  </p>
                )}
              </div>
            )}
          </div>
          {selected && page && (
            <div className="flex min-h-0 max-h-[50%] @min-[880px]:max-h-full">
              <Inspector entry={selected} page={page} open={open} dismiss={dismiss} />
            </div>
          )}
        </div>
      </div>
      {page && page.unresolvedReferences.length > 0 && (
        <section className="max-h-40 overflow-auto border-t px-5 py-3 text-xs">
          <h2 className="mb-1 font-semibold">References without a resolved target</h2>
          {page.unresolvedReferences.map((ref) => (
            <div
              key={ref.id}
              className="flex items-start justify-between gap-3 py-1 font-mono [overflow-wrap:anywhere]"
            >
              <span>{ref.specifier}</span>
              <span className="text-right text-muted-foreground">
                {ref.locations.map((l) => l.path + ':' + l.startLine).join(', ')}
              </span>
            </div>
          ))}
        </section>
      )}
      {page && (
        <footer className="flex items-center gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
          <Info className="size-3.5 shrink-0" aria-hidden="true" />
          {[
            page.limitations.includes('partial-coverage') ? 'Partial coverage' : 'Static analysis',
            ...page.limitations
              .filter((l) => l !== 'partial-coverage')
              .map((item) => limitations[item]),
          ].join(' · ')}
        </footer>
      )}
    </section>
  );
}
