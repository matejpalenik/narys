'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  Binding,
  RecordBrief,
} from '../../../../../../../docs/design/projection/inspector/src/model';
import { Button } from '../repository-canvas/narys-repository/Primitives/Button';
import {
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
} from '../repository-canvas/narys-repository/Primitives/Tabs';
import type { InspectionContext } from './inspector';
import { humanize } from './presentation';
import { SourceOccurrence } from './SourceOccurrence';
import type { WorkspaceProjectionProvider } from './workspace-provider';

/** Renders selection-bound evidence using the same Canvas inspector as Storybook. */
export function WorkspaceInspection({
  scene,
  selection,
  section,
  onSection,
  provider,
}: InspectionContext & { readonly provider: WorkspaceProjectionProvider }) {
  const binding = {
    schemaVersion: scene.schemaVersion,
    snapshotId: scene.request.scope.snapshotId,
    sceneId: scene.sceneId,
    selection,
  };
  const query = useQuery({
    queryKey: ['workspace-inspection', scene.sceneId, selection.kind, selection.id],
    queryFn: ({ signal }) => provider.inspect(scene, { ...binding, section: 'overview' }, signal),
    retry: false,
  });
  const overview = query.data?.section === 'overview' ? query.data.data : undefined;
  const subject: RecordBrief['id'] | undefined =
    overview?.primary?.id ??
    (overview?.detail.kind === 'control-flow' ? overview.detail.transitionId : undefined);
  const selectedTab = section === 'source' ? 'source' : 'overview';
  return (
    <section className="projection-inspector-section">
      <Tabs
        value={selectedTab}
        onValueChange={(value) => {
          if (value === 'overview' || value === 'source') onSection(value);
        }}
      >
        <TabsList aria-label="Inspector sections">
          <TabsTab value="overview" variant="ghost" size="xs">
            Overview
          </TabsTab>
          <TabsTab value="source" variant="ghost" size="xs">
            Source
          </TabsTab>
        </TabsList>
        <TabsPanel value="overview">
          {query.isError && <p role="alert">Inspection is unavailable.</p>}
          {query.isPending && <p role="status">Loading inspection…</p>}
          {overview && (
            <>
              {overview.detail.kind === 'invocation' && (
                <dl>
                  <dt>Established invocation</dt>
                  <dd>
                    <code>{overview.detail.writtenReferenceText}</code>
                  </dd>
                  <dt>Target resolution</dt>
                  <dd>{humanize(overview.detail.resolution)}</dd>
                  <dt>Effect assessment</dt>
                  <dd>{humanize(overview.detail.effectAssessment)}</dd>
                </dl>
              )}
              {overview.gapRecords.length > 0 && (
                <ul>
                  {overview.gapRecords.map((gap) => (
                    <li key={gap.gapId}>{gap.reason}</li>
                  ))}
                </ul>
              )}
              <p>
                {overview.assertionCount} assertions · {overview.subjectCount} subjects
              </p>
            </>
          )}
        </TabsPanel>
        <TabsPanel value="source">
          {query.isPending ? (
            <p role="status">Loading inspection…</p>
          ) : subject ? (
            <WorkspaceSource
              key={JSON.stringify([scene.sceneId, selection, subject])}
              scene={scene}
              binding={binding}
              recordId={subject}
              provider={provider}
            />
          ) : (
            <p>No direct source citation is available for this selection.</p>
          )}
        </TabsPanel>
      </Tabs>
    </section>
  );
}

function WorkspaceSource({
  scene,
  binding,
  recordId,
  provider,
}: {
  readonly scene: InspectionContext['scene'];
  readonly binding: Binding;
  readonly recordId: string;
  readonly provider: WorkspaceProjectionProvider;
}) {
  const [offset, setOffset] = useState(0);
  const [evidenceId, setEvidenceId] = useState<string>();
  const citation = { kind: 'record', recordId } as const;
  const evidence = useQuery({
    queryKey: [
      'workspace-evidence',
      scene.sceneId,
      binding.selection.kind,
      binding.selection.id,
      recordId,
      offset,
    ],
    queryFn: ({ signal }) =>
      provider.inspect(
        scene,
        {
          ...binding,
          section: 'evidence',
          citation,
          page: { offset, limit: 20 },
        },
        signal,
      ),
    retry: false,
  });
  const page = evidence.data?.section === 'evidence' ? evidence.data.page : undefined;
  const source = useQuery({
    queryKey: [
      'workspace-source',
      scene.sceneId,
      binding.selection.kind,
      binding.selection.id,
      recordId,
      evidenceId,
    ],
    enabled: evidenceId !== undefined,
    queryFn: ({ signal }) => {
      if (evidenceId === undefined) throw new Error('Select source evidence first.');
      return provider.inspect(
        scene,
        { ...binding, section: 'source', citation, evidenceId },
        signal,
      );
    },
    retry: false,
  });
  const excerpt = source.data?.section === 'source' ? source.data.data : undefined;
  return (
    <>
      {evidence.isPending && <p role="status">Loading source citations…</p>}
      {(evidence.isError || source.isError) && <p role="alert">Source evidence is unavailable.</p>}
      {page?.entries.length === 0 && <p>No source citation is available.</p>}
      {page?.entries.map((entry) => (
        <Button
          type="button"
          key={entry.id}
          variant="ghost"
          size="xs"
          onClick={() => setEvidenceId(entry.id)}
        >
          {entry.path} · {entry.startLine}
        </Button>
      ))}
      {page && offset > 0 && (
        <Button
          variant="ghost"
          size="xs"
          onClick={() => setOffset(Math.max(0, offset - page.limit))}
        >
          Previous citations
        </Button>
      )}
      {page?.nextOffset !== undefined && (
        <Button variant="ghost" size="xs" onClick={() => setOffset(page.nextOffset ?? 0)}>
          More citations
        </Button>
      )}
      {evidenceId !== undefined && source.isPending && <p role="status">Loading source excerpt…</p>}
      {excerpt?.status === 'verified' ? (
        <SourceOccurrence
          occurrence={{ ...excerpt.location, code: excerpt.excerpt, highlights: [] }}
        />
      ) : (
        excerpt && <p>{humanize(excerpt.status)}</p>
      )}
    </>
  );
}
