'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Binding, RecordBrief } from '@narys/projection/inspector-model';
import { scopedProjectionVersion, type ScopedExactScene } from '@narys/projection/scoped-model';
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
import { RelationshipContributions } from './RelationshipContributions';
import type { WorkspaceProjectionProvider } from './workspace-provider';

type WorkspaceInspectionBinding = Omit<Binding, 'schemaVersion'> & {
  readonly schemaVersion: InspectionContext['scene']['schemaVersion'];
};

/** Renders selection-bound evidence using the same Canvas inspector as Storybook. */
export function WorkspaceInspection({
  scene,
  selection,
  section,
  onSection,
  provider,
}: InspectionContext & { readonly provider: WorkspaceProjectionProvider }) {
  const [contribution, setContribution] = useState<string>();
  const grouped =
    scene.schemaVersion === scopedProjectionVersion &&
    scene.kind === 'graph' &&
    selection.kind === 'edge' &&
    scene.edges.some(
      (edge) =>
        edge.id === selection.id && edge.kind === 'relation' && edge.derivation === 'aggregated',
    );
  const binding = {
    schemaVersion: scene.schemaVersion,
    snapshotId: scene.request.scope.snapshotId,
    sceneId: scene.sceneId,
    selection,
  };
  const query = useQuery({
    queryKey: [
      'workspace-inspection',
      scene.sceneId,
      selection.kind,
      selection.id,
      provider.inspectionKey(scene),
      contribution,
    ],
    queryFn: ({ signal }) =>
      provider.inspect(scene, { ...binding, section: 'overview' }, signal, contribution),
    retry: false,
  });
  const overview = query.data?.section === 'overview' ? query.data.data : undefined;
  const interaction =
    overview?.detail.kind === 'relation' && overview.detail.contributions.length === 1
      ? overview.detail.contributions[0]
      : undefined;
  const relationship = interaction?.witness;
  const progression =
    overview?.detail.kind === 'relation' &&
    relationship?.kind === 'qualified' &&
    relationship.recordKind === 'WorkflowTransition'
      ? overview.detail.progression?.[0]
      : undefined;
  const request =
    overview?.detail.kind === 'relation' &&
    overview.detail.family === 'request' &&
    relationship?.kind === 'qualified' &&
    relationship.recordKind === 'frontend_backend_bridge.ReceiverAssessment'
      ? interaction
      : undefined;
  const relationshipSource =
    relationship?.kind === 'binding'
      ? relationship.callSiteId
      : relationship?.kind === 'qualified' &&
          relationship.recordKind === 'ModuleReferenceResolution'
        ? relationship.orderedWitness[1]
        : relationship?.kind === 'qualified' &&
            (relationship.recordKind === 'sql_database.StatementEffect' ||
              relationship.recordKind === 'backend_sql_bridge.WriteClaim' ||
              relationship.recordKind === 'auth_backend_bridge.AuthHandoffAssessment' ||
              relationship.recordKind === 'frontend.EventHandlerBinding' ||
              relationship.recordKind === 'nextjs_app_router.ComponentUse')
          ? relationship.recordId
          : undefined;
  const subject: RecordBrief['id'] | undefined =
    overview?.primary?.id ??
    (overview?.detail.kind === 'control-flow' ? overview.detail.transitionId : relationshipSource);
  const selectedTab =
    section === 'source' || (grouped && section === 'contributions') ? section : 'overview';
  return (
    <section className="projection-inspector-section">
      <Tabs
        value={selectedTab}
        onValueChange={(value) => {
          if (value === 'overview' || value === 'source' || (grouped && value === 'contributions'))
            onSection(value);
        }}
      >
        <TabsList aria-label="Inspector sections">
          <TabsTab value="overview" variant="ghost" size="xs">
            Overview
          </TabsTab>
          <TabsTab value="source" variant="ghost" size="xs">
            Source
          </TabsTab>
          {grouped && (
            <TabsTab value="contributions" variant="ghost" size="xs">
              Contributions
            </TabsTab>
          )}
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
              {progression && (
                <dl>
                  <dt>Workflow progression</dt>
                  <dd>
                    {humanize(progression.mechanism)} · {humanize(progression.basis)}
                  </dd>
                  <dt>Applicable context</dt>
                  <dd className="break-all">{interaction?.contextIds.join(', ') || 'Global'}</dd>
                  {progression.conditionEvidenceIds.length > 0 && (
                    <>
                      <dt>Conditions</dt>
                      <dd>{progression.conditionEvidenceIds.length} source citations</dd>
                    </>
                  )}
                </dl>
              )}
              {overview.authorization?.map(({ gateId, permission, outcome, conditions }) => (
                <dl key={gateId}>
                  <dt>Permission</dt>
                  <dd>{permission}</dd>
                  <dt>Source-defined outcome</dt>
                  <dd>{humanize(outcome)}</dd>
                  {conditions.length > 0 && (
                    <>
                      <dt>Conditions</dt>
                      <dd>
                        <ul>
                          {conditions.map((condition) => (
                            <li key={condition}>{condition}</li>
                          ))}
                        </ul>
                      </dd>
                    </>
                  )}
                </dl>
              ))}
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
          ) : progression ? (
            <div className="flex flex-col gap-3">
              {(
                [
                  ['Transition evidence', progression.transitionId],
                  ['Witness evidence', progression.witnessId],
                ] as const
              ).map(([label, recordId]) => (
                <section key={label} aria-label={label}>
                  <h3>{label}</h3>
                  <WorkspaceSource
                    key={JSON.stringify([scene.sceneId, selection, recordId, contribution])}
                    scene={scene}
                    binding={binding}
                    recordId={recordId}
                    provider={provider}
                    contribution={contribution}
                  />
                </section>
              ))}
            </div>
          ) : request ? (
            <div className="flex flex-col gap-3">
              <section aria-label="Browser request source">
                <h3>Browser request source</h3>
                <WorkspaceSource
                  key={JSON.stringify([scene.sceneId, selection, request.sourceId, contribution])}
                  scene={scene}
                  binding={binding}
                  recordId={request.sourceId}
                  provider={provider}
                  contribution={contribution}
                />
              </section>
              <section aria-label="Receiving operation source">
                <h3>Receiving operation source</h3>
                <WorkspaceSource
                  key={JSON.stringify([scene.sceneId, selection, request.targetId, contribution])}
                  scene={scene}
                  binding={binding}
                  recordId={request.targetId}
                  provider={provider}
                  contribution={contribution}
                />
              </section>
            </div>
          ) : subject ? (
            <WorkspaceSource
              key={JSON.stringify([scene.sceneId, selection, subject, contribution])}
              scene={scene}
              binding={binding}
              recordId={subject}
              provider={provider}
              contribution={contribution}
            />
          ) : (
            <p>No direct source citation is available for this selection.</p>
          )}
          {overview?.unresolvedWrites?.map(({ claimId, writtenTarget }) => {
            const label = `Unresolved write to ${writtenTarget}`;
            return (
              <section key={claimId} className="mt-3" aria-label={label}>
                <h3>{label}</h3>
                <WorkspaceSource
                  key={JSON.stringify([scene.sceneId, selection, claimId])}
                  scene={scene}
                  binding={binding}
                  recordId={claimId}
                  provider={provider}
                  contribution={contribution}
                />
              </section>
            );
          })}
        </TabsPanel>
        {grouped && scene.schemaVersion === scopedProjectionVersion && (
          <TabsPanel value="contributions">
            <WorkspaceContributions
              scene={scene}
              edgeId={selection.id}
              provider={provider}
              selected={contribution}
              onSelect={(id) => {
                setContribution(id);
                onSection('source');
              }}
            />
          </TabsPanel>
        )}
      </Tabs>
    </section>
  );
}

function WorkspaceContributions({
  scene,
  edgeId,
  provider,
  selected,
  onSelect,
}: {
  readonly scene: ScopedExactScene;
  readonly edgeId: string;
  readonly provider: WorkspaceProjectionProvider;
  readonly selected: string | undefined;
  readonly onSelect: (id: string) => void;
}) {
  const [offset, setOffset] = useState(0);
  const page = useQuery({
    queryKey: [
      'workspace-contributions',
      scene.sceneId,
      edgeId,
      provider.inspectionKey(scene),
      offset,
    ],
    queryFn: ({ signal }) => provider.contributions(scene, edgeId, { offset, limit: 6 }, signal),
    placeholderData: (previous) => previous,
    retry: false,
  });
  if (page.isError) return <p role="alert">Contributions are unavailable.</p>;
  if (page.data === undefined) return <p role="status">Loading contributions…</p>;
  return (
    <RelationshipContributions
      page={page.data}
      loading={page.isFetching}
      {...(selected === undefined ? {} : { selected })}
      onPage={setOffset}
      onSelect={onSelect}
    />
  );
}

function WorkspaceSource({
  scene,
  binding,
  recordId,
  provider,
  contribution,
}: {
  readonly scene: InspectionContext['scene'];
  readonly binding: WorkspaceInspectionBinding;
  readonly recordId: string;
  readonly provider: WorkspaceProjectionProvider;
  readonly contribution: string | undefined;
}) {
  const [offset, setOffset] = useState(0);
  const [evidenceId, setEvidenceId] = useState<string>();
  const citation = { kind: 'record', recordId } as const;
  const evidence = useQuery({
    queryKey: [
      'workspace-evidence',
      scene.sceneId,
      provider.inspectionKey(scene),
      contribution,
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
        contribution,
      ),
    retry: false,
  });
  const page = evidence.data?.section === 'evidence' ? evidence.data.page : undefined;
  const source = useQuery({
    queryKey: [
      'workspace-source',
      scene.sceneId,
      provider.inspectionKey(scene),
      contribution,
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
        contribution,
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
      {page?.entries.map((entry) => {
        const start =
          entry.startColumn === undefined
            ? String(entry.startLine)
            : `${entry.startLine}:${entry.startColumn}`;
        const end =
          entry.endColumn === undefined
            ? String(entry.endLine)
            : `${entry.endLine}:${entry.endColumn}`;
        return (
          <Button
            type="button"
            key={entry.id}
            variant="ghost"
            size="xs"
            onClick={() => setEvidenceId(entry.id)}
          >
            {entry.path} · {start === end ? start : `${start}–${end}`}
          </Button>
        );
      })}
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
