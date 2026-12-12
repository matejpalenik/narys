'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Binding, Citation, Overview, RecordBrief } from '@narys/projection/inspector-model';
import {
  sourceBindingProducer,
  witnessedSourceBindingVersion,
  type SourceBindingPolicyId,
} from '@narys/projection/workspace-inspection-provenance';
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
import { AdmissionEvidence } from './AdmissionEvidence';
import type { WorkspaceProjectionProvider } from './workspace-provider';

type WorkspaceInspectionBinding = Omit<Binding, 'schemaVersion'> & {
  readonly schemaVersion: InspectionContext['scene']['schemaVersion'];
};

const capabilityLimitations: Readonly<Record<string, string>> = {
  'capability-citation-unrelated': 'A citation did not support an admitted implementation.',
  'capability-class-ambiguous':
    'Source analysis could not identify one implementation method for the class.',
  'capability-connection-unconfirmed':
    'A proposed implementation has no source-checked connection to an entry.',
  'capability-dispatch-unconfirmed':
    'Source analysis could not establish a unique implementation for a call.',
  'capability-entry-body-unconfirmed': 'A proposed entry has no checked executable body.',
  'capability-entry-connection-unconfirmed':
    'A proposed entry has no connection to an admitted implementation.',
  'capability-entry-outside-exposing-scope': 'A proposed entry is outside the named scope.',
  'capability-entry-or-implementation-unestablished':
    'No proposed entry and implementation pair could be established.',
  'capability-traversal-limit': 'Source analysis reached its call traversal limit.',
  'capability-witness-source-unconfirmed': 'A decisive source excerpt could not be verified.',
  'invalid-capability-implementation': 'A proposed implementation has no checked executable body.',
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
              <WorkspaceKnowledge
                scene={scene}
                binding={binding}
                overview={overview}
                policy={query.data?.admissionPolicy ?? 'unknown'}
                interpretedLabel={query.data?.interpretedLabel === true}
                descriptionAssertionId={query.data?.descriptionAssertionId}
                provider={provider}
                contribution={contribution}
                associationId={
                  relationship?.kind === 'association' ? relationship.associationId : undefined
                }
              />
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
                    <li key={gap.gapId}>
                      {Object.hasOwn(capabilityLimitations, gap.reason)
                        ? capabilityLimitations[gap.reason]
                        : gap.reason}
                    </li>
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
                    citation={{ kind: 'record', recordId }}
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
                  citation={{ kind: 'record', recordId: request.sourceId }}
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
                  citation={{ kind: 'record', recordId: request.targetId }}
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
              citation={{ kind: 'record', recordId: subject }}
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
                  citation={{ kind: 'record', recordId: claimId }}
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

interface WorkspaceKnowledgeRead {
  readonly scene: InspectionContext['scene'];
  readonly binding: WorkspaceInspectionBinding;
  readonly provider: WorkspaceProjectionProvider;
  readonly contribution: string | undefined;
}

function WorkspaceKnowledge({
  overview,
  policy,
  interpretedLabel,
  descriptionAssertionId,
  associationId,
  ...read
}: WorkspaceKnowledgeRead & {
  readonly overview: Overview;
  readonly policy: SourceBindingPolicyId;
  readonly interpretedLabel: boolean;
  readonly descriptionAssertionId: string | undefined;
  readonly associationId: string | undefined;
}) {
  const { scene, binding, provider, contribution } = read;
  const [offset, setOffset] = useState(0);
  const selected = overview.primary;
  const targets = overview.detail.kind === 'contract' ? overview.detail.implementations : [];
  const content =
    selected?.recordKind === 'Operation' ||
    selected?.recordKind === 'Component' ||
    selected?.recordKind === 'System' ||
    selected?.recordKind === 'Callable' ||
    selected?.recordKind === 'WorkflowDefinition' ||
    associationId !== undefined;
  const assertions = useQuery({
    queryKey: ['workspace-knowledge', provider.inspectionKey(scene), binding, contribution, offset],
    enabled: content && overview.assertionCount > 0,
    queryFn: ({ signal }) =>
      provider.inspect(
        scene,
        { ...binding, section: 'assertions', page: { offset, limit: 32 } },
        signal,
        contribution,
      ),
    retry: false,
  });
  const page = assertions.data?.section === 'assertions' ? assertions.data.page : undefined;
  const description = page?.entries.find(
    (entry) =>
      entry.kind === 'fact' &&
      entry.id === descriptionAssertionId &&
      entry.subjectId === selected?.id,
  );
  const interpretation =
    description?.kind === 'fact' &&
    description.object.kind === 'literal' &&
    typeof description.object.value === 'string'
      ? description.object.value
      : undefined;
  const implementations = (page?.entries ?? []).flatMap((entry) => {
    if (entry.kind !== 'association' || entry.association.kind !== 'ImplementedBy') return [];
    const association = entry.association;
    if (association.sourceId !== selected?.id && association.id !== associationId) return [];
    return [
      {
        id: entry.id,
        label:
          targets.find(({ id }) => id === association.targetId)?.label ?? 'this implementation',
        evidence: <WorkspaceImplementationEvidence {...read} assertionId={entry.id} />,
      },
    ];
  });
  return (
    <AdmissionEvidence
      policy={policy}
      interpretedLabel={interpretedLabel}
      {...(interpretation === undefined ? {} : { interpretation })}
      implementations={implementations}
    >
      {assertions.isError && <p role="alert">Claim support is unavailable.</p>}
      {page && offset > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => setOffset(Math.max(0, offset - page.limit))}
        >
          Previous assertions
        </Button>
      )}
      {page?.nextOffset !== undefined && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => setOffset(page.nextOffset ?? 0)}
        >
          More assertions
        </Button>
      )}
    </AdmissionEvidence>
  );
}

function useWorkspaceSupports(
  { scene, binding, provider, contribution }: WorkspaceKnowledgeRead,
  assertionId: string | undefined,
) {
  return useQuery({
    queryKey: [
      'workspace-claim-support',
      provider.inspectionKey(scene),
      binding,
      contribution,
      assertionId,
    ],
    enabled: assertionId !== undefined,
    queryFn: ({ signal }) => {
      if (assertionId === undefined) throw new Error('Select an assertion first.');
      return provider.inspect(
        scene,
        { ...binding, section: 'supports', assertionId, page: { offset: 0, limit: 20 } },
        signal,
        contribution,
      );
    },
    retry: false,
  });
}

function WorkspaceImplementationEvidence({
  assertionId,
  ...read
}: WorkspaceKnowledgeRead & { readonly assertionId: string }) {
  const query = useWorkspaceSupports(read, assertionId);
  if (query.isPending) return <p role="status">Loading implementation support…</p>;
  if (query.isError) return <p role="alert">Implementation support is unavailable.</p>;
  const supports = query.data?.section === 'supports' ? query.data.page.entries : [];
  const established = supports.find(
    ({ basis, run }) =>
      basis === 'deterministic' ||
      (basis === 'source-supported' &&
        run.producer === sourceBindingProducer &&
        run.producerVersion === witnessedSourceBindingVersion),
  );
  const support = established ?? supports[0];
  if (support === undefined) return <p>No implementation support is available.</p>;
  return (
    <>
      <p>
        {established === undefined
          ? 'Recorded relationship without source confirmation'
          : 'Supported by source analysis'}
      </p>
      <WorkspaceSource
        {...read}
        citation={{ kind: 'support', assertionId, supportId: support.id }}
      />
    </>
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
  citation,
  provider,
  contribution,
}: {
  readonly scene: InspectionContext['scene'];
  readonly binding: WorkspaceInspectionBinding;
  readonly citation: Citation;
  readonly provider: WorkspaceProjectionProvider;
  readonly contribution: string | undefined;
}) {
  const [offset, setOffset] = useState(0);
  const [evidenceId, setEvidenceId] = useState<string>();
  const evidence = useQuery({
    queryKey: [
      'workspace-evidence',
      scene.sceneId,
      provider.inspectionKey(scene),
      contribution,
      binding.selection.kind,
      binding.selection.id,
      citation,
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
      citation,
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
            className="projection-evidence-button"
            onClick={() => setEvidenceId(entry.id)}
          >
            <span>
              {entry.path} · {start === end ? start : `${start}–${end}`}
            </span>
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
