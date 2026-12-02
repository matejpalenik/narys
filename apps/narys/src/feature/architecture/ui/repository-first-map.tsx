'use client';

import { useEffect, useRef, useState } from 'react';
import type { ObservationView, RepositoryAnalysisView, WorkspaceMapView } from '../view-contract';
import { Button } from '../../../ui/primitives/button';
import { ArchitectureCanvas } from './canvas';
import type { CanvasInspection } from './canvas-inspection';
import { ArchitectureInspector } from './inspector';
import { RepositoryOnboarding, type RepositoryOnboardingProps } from './repository-onboarding';
import './workspace.css';

/** Retains repository navigation and published source inspection in the first-map journey. */
export function RepositoryFirstMap({
  summary,
  readComponents,
  readObservation,
  ...onboarding
}: Omit<RepositoryOnboardingProps, 'components' | 'map'> & {
  readonly summary: WorkspaceMapView | undefined;
  readonly readComponents: (
    publicationId: string,
    commit: string,
    scopeId: string,
    signal: AbortSignal,
  ) => Promise<WorkspaceMapView>;
  readonly readObservation: (
    publicationId: string,
    commit: string,
    selection: CanvasInspection,
    signal: AbortSignal,
  ) => Promise<ObservationView | undefined>;
}) {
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
