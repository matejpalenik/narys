'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { IntlProvider } from 'react-intl';
import { Button } from '../../../ui/primitives/button';
import type {
  ComponentPathStep,
  ComponentSearchPage,
  ObservationView,
  ReadComponentSearch,
  RepositoryAnalysisView,
  SourceEvidenceView,
  WorkspaceMapView,
} from '../view-contract';
import type { CanvasInspection } from './canvas-inspection';
import { PinnedFiles } from './code-map';
import { RepositoryOnboarding, type RepositoryOnboardingProps } from './repository-onboarding';
import { ExpandableWorkflowCanvas } from './repository-canvas/narys-repository/Components/ExpandableWorkflowCanvas';
import { SearchInput } from './repository-canvas/narys-repository/Components/SearchInput';
import { useRepositoryIntl } from './repository-canvas/narys-repository/repository-intl';
import { messages } from './repository-canvas/narys-repository/messages';
import { layoutSystemMap } from './repository-canvas/runtime-boundary-layout';
import { publicationGraph } from './repository-canvas/publication-graph';
import type { ExpandableFlow } from './repository-canvas/expandable-flow';
import type { SourceExcerpt } from './evidence-panel';
import './workspace.css';

type ReadComponentPage = (
  publicationId: string,
  commit: string,
  scopeId: string,
  signal: AbortSignal,
  cursor?: string,
) => Promise<WorkspaceMapView>;

type FirstMapProps = Omit<RepositoryOnboardingProps, 'renderMap' | 'fileNavigation'> & {
  readonly summary: WorkspaceMapView | undefined;
  readonly readComponents: ReadComponentPage;
  readonly readComponentSearch?: ReadComponentSearch | undefined;
  readonly readObservation: (
    publicationId: string,
    commit: string,
    selection: CanvasInspection,
    signal: AbortSignal,
  ) => Promise<ObservationView | undefined>;
};

function excerpt(span: SourceEvidenceView): SourceExcerpt {
  return {
    path: span.path,
    code: span.excerpt,
    href: span.url,
    range: `${span.startLine}–${span.endLine}`,
    label: span.role,
  };
}

function layout(flow: ExpandableFlow, expanded: ReadonlySet<string>, title: string) {
  return layoutSystemMap(flow, expanded, title, true);
}

function LoadPage({
  scope,
  cursor,
  revision,
  publication,
  read,
  received,
}: {
  readonly scope: string;
  readonly cursor: string | undefined;
  readonly revision: string;
  readonly publication: string;
  readonly read: ReadComponentPage;
  readonly received: (scope: string, cursor: string | undefined, page: WorkspaceMapView) => void;
}) {
  useEffect(() => {
    const request = new AbortController();
    const receive = (page: WorkspaceMapView) => {
      if (!request.signal.aborted) received(scope, cursor, page);
    };
    void read(publication, revision, scope, request.signal, cursor).then(receive, () =>
      receive({ status: 'unavailable' }),
    );
    return () => request.abort();
  }, [scope, cursor, revision, publication, read, received]);
  return null;
}

function ComponentSearch({
  read,
  revision,
  publication,
  locate,
}: {
  readonly read: ReadComponentSearch;
  readonly revision: string;
  readonly publication: string;
  readonly locate: (
    hit: ComponentSearchPage['items'][number],
    signal: AbortSignal,
  ) => Promise<void>;
}) {
  const { t } = useRepositoryIntl();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState<string>();
  const [result, setResult] = useState<{ query: string; page?: ComponentSearchPage }>();
  const locating = useRef<AbortController>(null);
  const search = query.trim();
  useEffect(() => {
    if (!search) return;
    const request = new AbortController();
    const timeout = setTimeout(() => {
      void read(publication, revision, search, request.signal, cursor).then(
        (page) => {
          if (!request.signal.aborted) setResult({ query: search, page });
        },
        () => {
          if (!request.signal.aborted) setResult({ query: search });
        },
      );
    }, 140);
    return () => {
      clearTimeout(timeout);
      request.abort();
    };
  }, [search, cursor, read, revision, publication]);
  useEffect(() => () => locating.current?.abort(), []);
  const page = result?.query === search ? result.page : undefined;
  return (
    <div className="code-source-search">
      <SearchInput
        name="canvas-query"
        aria-label={t('searchNode')}
        placeholder={t('searchExample')}
        value={query}
        maxLength={120}
        onValueChange={(value) => {
          locating.current?.abort();
          setCursor(undefined);
          setQuery(value);
        }}
      />
      {search &&
        (page ? (
          <>
            {page.items.length === 0 && <p role="status">No components found.</p>}
            <ul className="code-map-root">
              {page.items.map((hit) => (
                <li key={hit.elementId}>
                  <Button
                    variant="ghost"
                    className="code-map-label"
                    type="button"
                    onClick={() => {
                      locating.current?.abort();
                      const request = new AbortController();
                      locating.current = request;
                      void locate(hit, request.signal).then(
                        () => {
                          if (!request.signal.aborted) {
                            setCursor(undefined);
                            setQuery('');
                          }
                        },
                        () => {
                          if (!request.signal.aborted) setResult({ query: search });
                        },
                      );
                    }}
                  >
                    {hit.label}
                  </Button>
                </li>
              ))}
            </ul>
            {page.nextCursor && (
              <Button variant="ghost" type="button" onClick={() => setCursor(page.nextCursor)}>
                More results
              </Button>
            )}
          </>
        ) : (
          <p role="status">
            {result?.query === search
              ? 'Component search is unavailable.'
              : 'Searching components…'}
          </p>
        ))}
    </div>
  );
}

function PublishedMap({
  repository,
  analysis,
  summary,
  readComponents,
  readComponentSearch,
  readObservation,
  readFiles,
  fileSearch,
  setFileSearch,
  initiallyFiles,
  onFilesView,
  projectBar,
  workspaceAnchor,
}: FirstMapProps & {
  readonly analysis: RepositoryAnalysisView;
  readonly summary: WorkspaceMapView;
  readonly projectBar: ReactNode;
  readonly workspaceAnchor: string;
  readonly fileSearch: string;
  readonly setFileSearch: (search: string) => void;
  readonly initiallyFiles: boolean;
  readonly onFilesView: (files: boolean) => void;
}) {
  const publication = analysis.firstMap?.publicationId ?? '';
  const revision = analysis.commit;
  const legacyScopes = summary.projectionRoot
    ? []
    : (summary.scopes?.filter((item) => item.parentId !== null) ?? []);
  const [scope, setScope] = useState<string>();
  const root = summary.projectionRoot ?? scope ?? legacyScopes[0]?.id ?? '';
  const [pages, setPages] = useState<ReadonlyMap<string, WorkspaceMapView>>(() => new Map());
  const [requests, setRequests] = useState<ReadonlyMap<string, { scope: string; cursor?: string }>>(
    () => new Map(),
  );
  const [location, setLocation] = useState<{ id: string }>();
  const flat = !summary.projectionRoot;
  // The graph is rebuilt only when the immutable page map changes.
  const graph = useMemo(() => {
    const currentPages = flat
      ? [...pages].filter(([key]) => key.startsWith(`${root}/`)).map(([, page]) => page)
      : pages.values();
    return publicationGraph(root, currentPages, flat);
  }, [root, pages, flat]);
  const workflow = useCallback(() => graph.flow, [graph.flow]);
  const received = useCallback(
    (scope: string, cursor: string | undefined, page: WorkspaceMapView) => {
      setPages((previous) => new Map(previous).set(`${scope}/${cursor ?? ''}`, page));
    },
    [],
  );
  const attempt = (scope: string, cursor?: string) => {
    if (!scope) return;
    const key = `${scope}/${cursor ?? ''}`;
    setRequests((previous) =>
      previous.has(key)
        ? previous
        : new Map(previous).set(key, {
            scope,
            ...(cursor && { cursor }),
          }),
    );
  };
  const requestScope = (id: string) => {
    const scope = graph.elements.get(id)?.expandableScopeId;
    if (scope && !pages.has(`${scope}/`)) attempt(scope);
  };
  const loadLocation = async (hit: ComponentSearchPage['items'][number], signal: AbortSignal) => {
    const loaded = await Promise.all(
      hit.path.map(
        async ({ scopeId, cursor }) =>
          [
            `${scopeId}/${cursor ?? ''}`,
            await readComponents(publication, revision, scopeId, signal, cursor),
          ] as const,
      ),
    );
    if (signal.aborted) return;
    if (!loaded.at(-1)?.[1].elements?.some(({ id }) => id === hit.elementId))
      throw new Error('The checked component location is unavailable.');
    setPages((previous) => new Map([...previous, ...loaded]));
    setLocation({ id: hit.elementId });
  };
  const loadRelationshipDestination = async (
    path: readonly ComponentPathStep[],
    signal: AbortSignal,
  ) => {
    const loaded = new Map<string, WorkspaceMapView>();
    let expectedScope = root;
    let destination: ComponentPathStep | undefined;
    for (const step of path) {
      if (step.scopeId !== expectedScope) return undefined;
      let cursor: string | undefined;
      const visited = new Set<string>();
      for (;;) {
        signal.throwIfAborted();
        const key = `${step.scopeId}/${cursor ?? ''}`;
        if (visited.has(key)) return undefined;
        visited.add(key);
        const page =
          pages.get(key) ??
          loaded.get(key) ??
          (await readComponents(publication, revision, step.scopeId, signal, cursor));
        if (page.status !== 'published' || page.commit !== revision) return undefined;
        loaded.set(key, page);
        const element = page.elements?.find(
          ({ id, scopeId }) => id === step.elementId && scopeId === step.scopeId,
        );
        if (element) {
          expectedScope = element.expandableScopeId ?? '';
          destination = step;
          break;
        }
        if (!page.nextCursor) return undefined;
        cursor = page.nextCursor;
      }
    }
    if (!destination || signal.aborted) return undefined;
    const location = { id: destination.elementId };
    setPages((previous) => new Map([...previous, ...loaded]));
    setLocation(location);
    return location;
  };
  const inspections = useRef(graph.inspections);
  useEffect(() => {
    inspections.current = graph.inspections;
  }, [graph.inspections]);
  const readEvidence = useCallback(
    async (id: string, signal: AbortSignal) => {
      const inspection = inspections.current.get(id);
      if (!inspection) return;
      const observation = await readObservation(publication, revision, inspection, signal);
      if (!observation || 'kind' in observation) return;
      const sources = [
        ...(observation.evidence ? [excerpt(observation.evidence)] : []),
        ...(observation.targetEvidence ? [excerpt(observation.targetEvidence)] : []),
        ...(observation.additionalEvidence ?? []).map(excerpt),
      ];
      return { detail: observation.description, sources };
    },
    [publication, revision, readObservation],
  );

  const rootPage = pages.get(`${root}/`);
  const latest = new Map<string, WorkspaceMapView>();
  for (const [key, page] of pages) latest.set(key.slice(0, key.lastIndexOf('/')), page);
  const footer = (
    <>
      {legacyScopes.length > 1 && (
        <div className="repository-publication-scopes">
          {legacyScopes.map((item) => (
            <Button
              key={item.id}
              variant="ghost"
              type="button"
              aria-pressed={root === item.id}
              onClick={() => {
                setScope(item.id);
                setLocation(undefined);
              }}
            >
              {item.label}
            </Button>
          ))}
        </div>
      )}
      {[...latest].map(([scopeId, page]) => (
        <div key={scopeId} className="repository-publication-page">
          {page.status === 'unavailable' && scopeId !== root && (
            <p role="status">Components are unavailable for this scope.</p>
          )}
          {page.nextCursor && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={requests.has(`${scopeId}/${page.nextCursor}`)}
              onClick={() => attempt(scopeId, page.nextCursor ?? undefined)}
            >
              Load more {page.scopes?.find((item) => item.id === scopeId)?.label ?? 'components'}
            </Button>
          )}
        </div>
      ))}
    </>
  );

  return (
    <>
      {root && !rootPage && (
        <LoadPage
          key={`root-page:${root}`}
          scope={root}
          cursor={undefined}
          revision={revision}
          publication={publication}
          read={readComponents}
          received={received}
        />
      )}
      {[...requests].map(
        ([key, request]) =>
          !pages.has(key) && (
            <LoadPage
              key={key}
              scope={request.scope}
              cursor={request.cursor}
              revision={revision}
              publication={publication}
              read={readComponents}
              received={received}
            />
          ),
      )}
      <ExpandableWorkflowCanvas
        key={root}
        title={repository}
        section="Repository overview"
        snapshot={{ repository, revision, url: `${analysis.sourceUrl}/tree/${revision}` }}
        workflow={workflow}
        canvasLayout={layout}
        sourceNavigation={graph.navigation}
        relationships={{ mode: 'arrows', items: graph.references }}
        hideHeading
        codeMap
        nodeFocus
        fitOverview
        preserveViewportOnToggle
        movableNodes
        dragFromCard
        emptyState={
          !graph.flow.states.length && !legacyScopes.length ? (
            <div className="repository-publication-status" role="status">
              {rootPage
                ? 'Components are unavailable for this publication.'
                : 'Loading components…'}
            </div>
          ) : undefined
        }
        publication={{
          projectBar,
          workspaceAnchor,
          initiallyFiles,
          onFilesView,
          location,
          loadRelationshipDestination,
          requestScope,
          readEvidence,
          footer,
          files: (
            <PinnedFiles
              analysis={analysis}
              readFiles={readFiles}
              search={fileSearch}
              setSearch={setFileSearch}
            />
          ),
          search:
            summary.projectionRoot && readComponentSearch ? (
              <ComponentSearch
                read={readComponentSearch}
                revision={revision}
                publication={publication}
                locate={loadLocation}
              />
            ) : undefined,
        }}
      />
    </>
  );
}

/** Mounts the Full Repository canvas against the current pinned publication. */
export function RepositoryFirstMap({ summary, ...props }: FirstMapProps) {
  const [fileSearch, setFileSearch] = useState('');
  const [files, setFiles] = useState(false);
  const analysis = props.analysis;
  const publication = analysis?.firstMap?.publicationId;
  return (
    <IntlProvider locale="en" defaultLocale="en" messages={messages.en}>
      <RepositoryOnboarding
        {...props}
        fileNavigation={{
          search: fileSearch,
          setSearch: (search) => {
            setFiles(true);
            setFileSearch(search);
          },
          onViewChange: setFiles,
        }}
        renderMap={
          summary && analysis && publication
            ? ({ projectBar, workspaceAnchor }) => (
                <PublishedMap
                  key={publication}
                  {...props}
                  analysis={analysis}
                  summary={summary}
                  projectBar={projectBar}
                  workspaceAnchor={workspaceAnchor}
                  fileSearch={fileSearch}
                  setFileSearch={setFileSearch}
                  initiallyFiles={files}
                  onFilesView={setFiles}
                />
              )
            : undefined
        }
      />
    </IntlProvider>
  );
}
