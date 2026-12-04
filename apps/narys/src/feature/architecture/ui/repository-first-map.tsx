'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ComponentSearchPage,
  ObservationView,
  ReadComponentSearch,
  RepositoryAnalysisView,
  WorkspaceMapView,
} from '../view-contract';
import { Button } from '../../../ui/primitives/button';
import { Input } from '../../../ui/primitives/input';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ArchitectureCanvas } from './canvas';
import type { CanvasInspection } from './canvas-inspection';
import { ArchitectureInspector } from './inspector';
import { RepositoryOnboarding, type RepositoryOnboardingProps } from './repository-onboarding';
import {
  groupRepositoryElements,
  RepositoryArchitectureCanvas,
} from './repository-architecture-canvas';
import './workspace.css';

type ReadComponentPage = (
  publicationId: string,
  commit: string,
  scopeId: string,
  signal: AbortSignal,
  cursor?: string,
) => Promise<WorkspaceMapView>;

function LoadComponentPage({
  scopeId,
  cursor,
  publicationId,
  commit,
  read,
  onLoad,
}: {
  readonly scopeId: string;
  readonly cursor: string | undefined;
  readonly publicationId: string;
  readonly commit: string;
  readonly read: ReadComponentPage;
  readonly onLoad: (scopeId: string, cursor: string | undefined, value: WorkspaceMapView) => void;
}) {
  useEffect(() => {
    const request = new AbortController();
    void read(publicationId, commit, scopeId, request.signal, cursor)
      .then((value) => {
        if (!request.signal.aborted) onLoad(scopeId, cursor, value);
      })
      .catch(() => {
        if (!request.signal.aborted) onLoad(scopeId, cursor, { status: 'unavailable' });
      });
    return () => request.abort();
  }, [scopeId, cursor, publicationId, commit, read, onLoad]);
  return null;
}

function ExpandableFirstMap({
  root,
  publicationId,
  revision,
  readComponents,
  readComponentSearch,
  readObservation,
  onboarding,
}: {
  readonly root: string;
  readonly publicationId: string;
  readonly revision: string;
  readonly readComponents: ReadComponentPage;
  readonly readComponentSearch?: ReadComponentSearch | undefined;
  readonly readObservation: FirstMapProps['readObservation'];
  readonly onboarding: Omit<RepositoryOnboardingProps, 'components' | 'map'>;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [pages, setPages] = useState<ReadonlyMap<string, WorkspaceMapView>>(() => new Map());
  const [more, setMore] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [selection, setSelection] = useState<CanvasInspection>();
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [locate, setLocate] = useState<{ readonly elementId: string } | null>(null);
  const [overview, setOverview] = useState(0);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<{ search: string; page: ComponentSearchPage }>();
  const [searchError, setSearchError] = useState<string>();
  const [searchCursor, setSearchCursor] = useState<string>();
  const locating = useRef<AbortController>(null);
  const [evidence, setEvidence] = useState<{
    claimId: string;
    value: ObservationView | undefined;
  }>();
  const opener = useRef<HTMLElement>(null);
  const toggle = useCallback((scope: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(scope)) next.delete(scope);
      else next.add(scope);
      return next;
    });
  }, []);
  const inspect = useCallback((next: CanvasInspection, origin: HTMLElement) => {
    opener.current = origin;
    setSelection(next);
  }, []);
  const save = useCallback((scope: string, cursor: string | undefined, value: WorkspaceMapView) => {
    setPages((previous) => new Map(previous).set(`${scope}/${cursor ?? ''}`, value));
    if (cursor)
      setMore((previous) => {
        const next = new Map(previous);
        next.delete(scope);
        return next;
      });
  }, []);
  useEffect(() => {
    if (!selection) return;
    const request = new AbortController();
    const receive = (value: ObservationView | undefined) => {
      if (!request.signal.aborted) setEvidence({ claimId: selection.claimId, value });
    };
    void readObservation(publicationId, revision, selection, request.signal).then(receive, () =>
      receive(undefined),
    );
    return () => request.abort();
  }, [selection, publicationId, revision, readObservation]);
  const searchTerm = search.trim();
  useEffect(() => {
    if (!searchTerm || !readComponentSearch) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      void readComponentSearch(
        publicationId,
        revision,
        searchTerm,
        controller.signal,
        searchCursor,
      ).then(
        (page) => {
          if (!controller.signal.aborted) {
            setSearchError(undefined);
            setResults({ search: searchTerm, page });
          }
        },
        () => {
          if (!controller.signal.aborted) setSearchError(searchTerm);
        },
      );
    }, 140);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [publicationId, revision, readComponentSearch, searchTerm, searchCursor]);
  useEffect(() => () => locating.current?.abort(), []);

  const visibleScopes = [root, ...expanded];
  const groupElements = groupRepositoryElements(
    [...pages.values()].flatMap((page) => page.elements ?? []),
  );
  const locateElement = (elementId: string) => {
    setFocusedId(elementId);
    setLocate({ elementId });
  };
  const returnToOverview = () => {
    locating.current?.abort();
    setExpanded(new Set());
    setSearch('');
    setFocusedId(null);
    setLocate(null);
    setOverview((count) => count + 1);
  };
  const openSearchHit = async (hit: ComponentSearchPage['items'][number]) => {
    locating.current?.abort();
    const controller = new AbortController();
    locating.current = controller;
    try {
      const loaded = await Promise.all(
        hit.path.map(
          async ({ scopeId, cursor }) =>
            [
              `${scopeId}/${cursor ?? ''}`,
              await readComponents(publicationId, revision, scopeId, controller.signal, cursor),
            ] as const,
        ),
      );
      if (controller.signal.aborted) return;
      if (!loaded.at(-1)?.[1].elements?.some(({ id }) => id === hit.elementId))
        throw new Error('The checked component location is unavailable.');
      setPages((previous) => new Map([...previous, ...loaded]));
      setExpanded(
        (previous) =>
          new Set([
            ...previous,
            ...hit.path.map(({ scopeId }) => scopeId).filter((scopeId) => scopeId !== root),
          ]),
      );
      locateElement(hit.elementId);
      setSearch('');
      setSearchCursor(undefined);
    } catch {
      if (!controller.signal.aborted) setSearchError(searchTerm);
    }
  };
  const directory = (scope: string) => (
    <ul className="repository-component-directory">
      {(groupElements.get(scope) ?? []).map((element) => (
        <li key={element.id}>
          <div className="repository-component-directory-row">
            {element.expandableScopeId ? (
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label={`Toggle ${element.name} in Code map`}
                aria-expanded={expanded.has(element.expandableScopeId)}
                onClick={() => {
                  if (element.expandableScopeId) toggle(element.expandableScopeId);
                }}
              >
                {expanded.has(element.expandableScopeId) ? (
                  <ChevronDown aria-hidden="true" />
                ) : (
                  <ChevronRight aria-hidden="true" />
                )}
              </Button>
            ) : (
              <span aria-hidden="true" className="repository-component-directory-leaf">
                ·
              </span>
            )}
            <Button
              variant="ghost"
              type="button"
              className="repository-component-directory-locate"
              aria-label={`Locate ${element.name} on canvas`}
              aria-pressed={focusedId === element.id}
              onClick={() => locateElement(element.id)}
            >
              {element.name}
            </Button>
          </div>
          {element.expandableScopeId &&
            expanded.has(element.expandableScopeId) &&
            directory(element.expandableScopeId)}
        </li>
      ))}
    </ul>
  );
  return (
    <RepositoryOnboarding
      {...onboarding}
      components={
        <div className="repository-component-nav">
          <Button type="button" variant="link" onClick={returnToOverview}>
            Return to overview
          </Button>
          <Input
            type="search"
            aria-label="Find a component"
            placeholder="Find a component"
            maxLength={120}
            value={search}
            onChange={(event) => {
              locating.current?.abort();
              setSearchCursor(undefined);
              setSearch(event.currentTarget.value);
            }}
          />
          {searchTerm && readComponentSearch ? (
            <div className="repository-component-search">
              {searchError === searchTerm ? (
                <p role="status">Component search is unavailable.</p>
              ) : results?.search !== searchTerm ? (
                <p role="status">Searching components…</p>
              ) : results.page.items.length === 0 ? (
                <p role="status">No components found.</p>
              ) : (
                <>
                  <ul className="repository-component-directory">
                    {results.page.items.map((hit) => (
                      <li key={hit.elementId}>
                        <Button
                          variant="ghost"
                          type="button"
                          onClick={() => void openSearchHit(hit)}
                        >
                          {hit.label}
                        </Button>
                      </li>
                    ))}
                  </ul>
                  {results.page.nextCursor && (
                    <Button
                      variant="ghost"
                      type="button"
                      onClick={() => setSearchCursor(results.page.nextCursor)}
                    >
                      More results
                    </Button>
                  )}
                </>
              )}
            </div>
          ) : searchTerm ? (
            <ul className="repository-component-directory">
              {visibleScopes
                .flatMap((id) => groupElements.get(id) ?? [])
                .filter(({ name }) => name.toLowerCase().includes(searchTerm.toLowerCase()))
                .map(({ id, name }) => (
                  <li key={id}>
                    <Button variant="ghost" type="button" onClick={() => locateElement(id)}>
                      {name}
                    </Button>
                  </li>
                ))}
            </ul>
          ) : (
            directory(root)
          )}
        </div>
      }
      map={
        <div className="repository-first-map-stage">
          {visibleScopes.map((scopeId) => {
            const cursor = more.get(scopeId);
            const previous = [...pages.entries()]
              .filter(([key]) => key.startsWith(`${scopeId}/`))
              .at(-1)?.[1];
            const nextCursor = previous?.nextCursor;
            return (
              <div
                className="repository-component-paging"
                key={scopeId}
                style={{ bottom: 16 + visibleScopes.indexOf(scopeId) * 32 }}
              >
                {(!pages.has(`${scopeId}/`) || cursor) && (
                  <LoadComponentPage
                    {...{ scopeId, cursor, publicationId, onLoad: save }}
                    commit={revision}
                    read={readComponents}
                  />
                )}
                {nextCursor && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={cursor !== undefined}
                    onClick={() => {
                      setMore((next) => new Map(next).set(scopeId, nextCursor));
                    }}
                  >
                    Load more {previous?.scopes?.[0]?.label ?? 'components'}
                  </Button>
                )}
                {previous?.status === 'unavailable' && (
                  <p role="status">Components are unavailable for this scope.</p>
                )}
              </div>
            );
          })}
          <RepositoryArchitectureCanvas
            root={root}
            pages={[...pages.values()]}
            expandedIds={expanded}
            selectedId={selection?.id ?? null}
            focusedId={focusedId}
            locate={locate}
            overview={overview}
            onFocus={setFocusedId}
            onToggle={toggle}
            onInspect={inspect}
          />
          {selection && (
            <ArchitectureInspector
              title={selection.label}
              revision={revision}
              observation={evidence?.claimId === selection.claimId ? evidence.value : undefined}
              loading={evidence?.claimId !== selection.claimId}
              onClose={() => {
                setSelection(undefined);
                opener.current?.focus({ preventScroll: true });
              }}
            />
          )}
        </div>
      }
    />
  );
}

type FirstMapProps = Omit<RepositoryOnboardingProps, 'components' | 'map'> & {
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

/** Retains repository navigation and published source inspection in the first-map journey. */
export function RepositoryFirstMap({ summary, ...props }: FirstMapProps) {
  const publicationId = props.analysis?.firstMap?.publicationId;
  if (summary?.projectionRoot && publicationId && props.analysis) {
    const { readComponents, readComponentSearch, readObservation, ...onboarding } = props;
    return (
      <ExpandableFirstMap
        key={publicationId}
        root={summary.projectionRoot}
        publicationId={publicationId}
        revision={props.analysis.commit}
        {...{ readComponents, readComponentSearch, readObservation, onboarding }}
      />
    );
  }
  return <LegacyFirstMap summary={summary} {...props} />;
}

function LegacyFirstMap({
  summary,
  readComponents,
  readObservation,
  ...onboarding
}: FirstMapProps) {
  const [scope, setScope] = useState<string>();
  const [page, setPage] = useState<
    { readonly key: string; readonly value: WorkspaceMapView } | undefined
  >();
  const [selection, setSelection] = useState<CanvasInspection>();
  const [evidence, setEvidence] = useState<{
    readonly key: string;
    readonly value: ObservationView | undefined;
  }>();
  const opener = useRef<HTMLElement>(null);
  const analysis: RepositoryAnalysisView | undefined = onboarding.analysis;
  const publicationId = analysis?.firstMap?.publicationId;
  const revision = analysis?.commit;
  const scopes = (summary?.scopes ?? []).filter((item) => item.parentId !== null);
  const scopeId = scopes.some((item) => item.id === scope) ? scope : scopes[0]?.id;
  const pageKey = publicationId && scopeId ? `${publicationId}/${scopeId}` : undefined;
  const evidenceKey =
    publicationId && selection
      ? `${publicationId}/${selection.scopeId}/${selection.claimId}`
      : undefined;

  useEffect(() => {
    if (!publicationId || !revision || !scopeId || !pageKey) return;
    const request = new AbortController();
    void readComponents(publicationId, revision, scopeId, request.signal)
      .then((value) => {
        if (!request.signal.aborted) setPage({ key: pageKey, value });
      })
      .catch(() => {
        if (!request.signal.aborted) setPage({ key: pageKey, value: { status: 'unavailable' } });
      });
    return () => request.abort();
  }, [publicationId, revision, scopeId, pageKey, readComponents]);

  useEffect(() => {
    if (!publicationId || !revision || !selection || !evidenceKey) return;
    const request = new AbortController();
    void readObservation(publicationId, revision, selection, request.signal)
      .then((value) => {
        if (!request.signal.aborted) setEvidence({ key: evidenceKey, value });
      })
      .catch(() => {
        if (!request.signal.aborted) setEvidence({ key: evidenceKey, value: undefined });
      });
    return () => request.abort();
  }, [publicationId, revision, selection, evidenceKey, readObservation]);

  const canvasPage = page?.key === pageKey ? page?.value : undefined;
  return (
    <RepositoryOnboarding
      {...onboarding}
      components={
        publicationId ? (
          <div className="repository-first-map-components">
            {scopes.map((item) => (
              <Button
                key={item.id}
                variant="ghost"
                aria-pressed={scopeId === item.id}
                onClick={() => {
                  setScope(item.id);
                  setSelection(undefined);
                }}
              >
                {item.label}
              </Button>
            ))}
          </div>
        ) : undefined
      }
      map={
        publicationId && revision && scopeId ? (
          <div className="repository-first-map-stage">
            {canvasPage?.status === 'published' ? (
              <ArchitectureCanvas
                map={canvasPage}
                scopeId={scopeId}
                selectedId={selection?.id ?? null}
                inspecting={Boolean(selection)}
                onInspect={(next, origin) => {
                  opener.current = origin;
                  setSelection(next);
                }}
              />
            ) : (
              <p role="status">
                {canvasPage
                  ? 'Components are unavailable for this publication.'
                  : 'Loading components…'}
              </p>
            )}
            {selection && (
              <ArchitectureInspector
                title={selection.label}
                revision={revision}
                observation={evidence?.key === evidenceKey ? evidence?.value : undefined}
                loading={evidence?.key !== evidenceKey}
                onClose={() => {
                  setSelection(undefined);
                  opener.current?.focus({ preventScroll: true });
                }}
              />
            )}
          </div>
        ) : undefined
      }
    />
  );
}
