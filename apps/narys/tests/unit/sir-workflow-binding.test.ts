import type { FindingSourceAnchor } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import type { Snapshot } from '@narys/semantic-model';
import { describe, expect, it } from 'vitest';
import type { ProjectionRequest } from '@narys/projection/model';
import pins from '@narys/projection/policy-pins.json';
import type { AccessGrant } from '@narys/shared/architecture/application/workspace-access';
import { ProjectionContextError, SirProjection, WorkflowAccess } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import scopedPins from '@narys/projection/scoped-policy-pins.json';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { WorkspaceProjectionProvider } from '../../../storybook/fixtures/projection/workspace-provider';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { WorkHandoffFixture } from '../support/work-handoff-fixture';
import { ContextualWorkflowFixture } from '../support/contextual-workflow-fixture';

const path = WorkHandoffFixture.path;
const start = '2026-12-05T00:00:00.000Z';
const snapshotSchema = new SirSnapshotSchema();

class WorkflowBindingFixture {
  private constructor() {}

  public static range(
    this: void,
    startLine: number,
    endLine = startLine,
  ): Extract<FindingSourceAnchor['range'], { kind: 'lines' }> {
    return {
      kind: 'lines' as const,
      startLine,
      endLine,
    };
  }

  public static anchor(
    this: void,
    line: number,
  ): {
    readonly path: string;
    readonly range: Extract<FindingSourceAnchor['range'], { kind: 'lines' }>;
  } {
    return { path, range: WorkflowBindingFixture.range(line) };
  }

  public static source(
    this: void,
    kind: 'invocation' | 'callable',
    line: number,
  ): { readonly kind: 'source'; readonly anchor: FindingSourceAnchor } {
    return {
      kind: 'source',
      anchor: { ...WorkflowBindingFixture.anchor(line), kind },
    };
  }

  public static bind(
    this: void,
    code: string,
    findings: readonly unknown[],
    background = false,
  ): ReturnType<typeof WorkHandoffFixture.bind> & { readonly snapshot: Snapshot } {
    const bytes = Buffer.from(code);
    const origin = { repository: 'fixture:workflow', revision: CanonicalIdentity.sha256(bytes) };
    const structure = new TypeScriptSirAnalysis()
      .extract({ origin, files: [{ path, bytes }], startedAt: start })
      .candidate();
    const result = WorkHandoffFixture.bind({
      origin,
      structure,
      bytes,
      findings,
      background,
      startedAt: start,
    });
    return { ...result, snapshot: snapshotSchema.payload(result.draft.candidate()) };
  }
}

describe('canonical workflow binding', () => {
  it('uses the single entry of a bound workflow without using its inferred grouping as SQL evidence', async () => {
    const { anchor, source } = WorkflowBindingFixture;
    const { snapshot } = WorkflowBindingFixture.bind(
      [
        "import { DatabaseSync } from 'node:sqlite';",
        "const db=new DatabaseSync(':memory:');",
        "db.exec('CREATE TABLE counters (v INTEGER)');",
        'export function refresh(){return fetchTotals();}',
        "function fetchTotals(){return db.prepare('SELECT v FROM counters').all();}",
        "export function clear(){db.prepare('DELETE FROM counters').run();}",
      ].join('\n'),
      [
        {
          kind: 'workflow',
          id: 'refresh',
          name: 'Refresh totals',
          objective: 'Display the counters.',
          basis: 'inferred',
          evidence: [anchor(4), anchor(5)],
          entries: ['start'],
          steps: [
            {
              id: 'start',
              name: 'Start',
              participant: source('callable', 4),
              occurrence: anchor(4),
            },
            { id: 'read', name: 'Read', participant: source('callable', 5), occurrence: anchor(5) },
          ],
          transitions: [
            {
              from: 'start',
              to: 'read',
              basis: 'source-supported',
              evidence: [anchor(4)],
              progression: { kind: 'invocation', witness: { ...anchor(4), kind: 'invocation' } },
            },
          ],
        },
      ],
    );
    const definition = snapshot.records.find((r) => r.kind === 'WorkflowDefinition');
    if (!definition) throw Error('Missing workflow.');
    const query = {
      targetId: definition.id,
      snapshotId: snapshot.snapshotId,
      context: { kind: 'contextless' },
    } as const;
    const result = WorkflowAccess.project(snapshot, query);
    expect(result.workflowBasis).toBe('inferred');
    expect(result.reads.map((s) => s.tableName)).toEqual(['counters']);
    expect(result.writes).toEqual([]);
    const budget = new StructureReadBudget({
      statements: 250,
      rows: 5000,
      bytes: 6000000,
      items: 20000,
      timeoutMs: 5000,
    });
    expect(
      await WorkflowAccess.read(new InMemoryStructureFacts(snapshot, budget), query, budget),
    ).toEqual({ kind: 'ready', value: result });
    const missing = {
      ...snapshot,
      associations: snapshot.associations.filter(
        (a) => a.kind !== 'sql_database.HasStatementInvocation',
      ),
    };
    expect(WorkflowAccess.project(missing, query).reads).toEqual([]);
  });
  it.each([RecordKinds.WorkflowTransition, RecordKinds.WorkflowDefinition] as const)(
    'offers independently supported contexts for %s and refuses to combine their assertions',
    async (qualifiedKind) => {
      const code = WorkHandoffFixture.source();
      const { snapshot } = WorkflowBindingFixture.bind(
        code,
        [
          ...WorkHandoffFixture.findings(),
          {
            kind: 'system-purpose',
            id: 'system',
            name: 'Queue',
            purpose: 'Run queued jobs.',
            basis: 'inferred',
            evidence: [{ path, range: WorkflowBindingFixture.range(1, 7) }],
          },
        ],
        true,
      );
      const system = snapshot.records.find(({ kind }) => kind === RecordKinds.System);
      const transition = snapshot.records.find(
        ({ kind }) => kind === RecordKinds.WorkflowTransition,
      );
      const revision = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
      if (!system || !transition || revision?.kind !== RecordKinds.SourceRevision)
        throw new Error('Missing workflow fixture and origin.');
      const qualifiedSubject = snapshot.records.find(({ kind }) => kind === qualifiedKind);
      const assertion = snapshot.provenance.facts.find(
        ({ subjectId }) => subjectId === qualifiedSubject?.id,
      );
      const premise = assertion?.supports[0];
      if (!premise) throw new Error('Missing checked workflow assertion.');
      const ids = ['queue-primary', 'queue-recovery'];
      const { snapshotId: previous, ...body } = snapshot;
      const qualified = {
        ...body,
        contexts: ids.map((id) => ({
          id,
          kind: 'application-resolution' as const,
          evidenceIds: transition.evidenceIds,
        })),
        provenance: {
          ...body.provenance,
          facts: body.provenance.facts.map((fact) =>
            fact === assertion
              ? { ...fact, supports: ids.map((contextId) => ({ ...premise, contextId })) }
              : fact,
          ),
        },
      };
      const snapshotId = CanonicalIdentity.snapshotId(qualified);
      expect(snapshotId).not.toBe(previous);
      const validated = SirDraft.reconstruct(snapshotSchema.payload({ ...qualified, snapshotId }));
      const origin = {
        repository: revision.repositoryIdentifier,
        revision: revision.revisionIdentifier,
      };
      validated.verifyEvidence({ read: () => Buffer.from(code) }, origin, []);
      const canonical = validated.candidate();
      const wire = new ScopedProjectionWire();
      const request = wire.request({
        schemaVersion: scopedPins.version,
        scope: {
          snapshotId: canonical.snapshotId,
          anchor: { kind: 'record', recordId: system.id },
          lens: 'workflow',
          perspective: 'workflow',
          context: { kind: 'contextless' },
          route: [],
          policyVersion: scopedPins.version,
          policyDigest: scopedPins.policyDigest,
        },
        detail: 'overview',
        mode: 'membership',
        budget: { maxPrimary: 12, maxNodes: 24, maxEdges: 48 },
        expandedNodeIds: [],
      });
      const work = new StructureReadBudget({
        statements: 400,
        rows: 5000,
        items: 10000,
        bytes: 5_000_000,
        timeoutMs: 3000,
      });
      const reader = new InMemoryStructureFacts(canonical, work);
      const bounded = await VerifiedStructureFacts.collect(reader, request, work);
      if (bounded.kind !== 'ready') throw new Error(bounded.reason);
      const index = wire.scene(
        SirProjection.forScopedRequest(bounded.value, request, 'fixture').scene(request),
      );
      const provider = new WorkspaceProjectionProvider('fixture-workflow');
      const choices = provider.actions(index);
      if (qualifiedKind === RecordKinds.WorkflowDefinition) {
        expect(index.kind).toBe('member-list');
        if (index.kind === 'member-list')
          expect(
            index.page.entries.some(
              ({ recordKind }) => recordKind === RecordKinds.WorkflowDefinition,
            ),
          ).toBe(false);
      }
      expect(choices.map(({ destination }) => destination.request.scope.context)).toEqual(
        ids.map((id) => ({ kind: 'selected', ids: [id] })),
      );
      expect(choices.every(({ requiresChoice }) => requiresChoice === true)).toBe(true);
      for (const [i, choice] of choices.entries()) {
        let selected = wire.request(choice.destination.request);
        let facts = await VerifiedStructureFacts.collect(reader, selected, work);
        if (facts.kind !== 'ready') throw new Error(facts.reason);
        let scene = wire.scene(
          SirProjection.forScopedRequest(facts.value, selected, 'fixture').scene(selected),
        );
        if (qualifiedKind === RecordKinds.WorkflowDefinition) {
          const definition = provider.actions(scene).find(({ destination }) => {
            const { anchor } = destination.request.scope;
            const context = destination.request.scope.context;
            return (
              anchor.kind === 'record' &&
              anchor.recordId === qualifiedSubject?.id &&
              context.kind === 'selected' &&
              context.ids[0] === ids[i]
            );
          });
          selected = wire.request(definition?.destination.request);
          facts = await VerifiedStructureFacts.collect(reader, selected, work);
          if (facts.kind !== 'ready') throw new Error(facts.reason);
          scene = wire.scene(
            SirProjection.forScopedRequest(facts.value, selected, 'fixture').scene(selected),
          );
        }
        if (scene.kind !== 'graph') throw new Error('Missing qualified workflow.');
        expect(scene.edges).toHaveLength(1);
        expect(scene.edges[0]).toMatchObject({
          contributions: [{ contextIds: [ids[i]], witness: { recordId: transition.id } }],
        });
      }
      const choice = choices[0];
      if (!choice) throw new Error('Missing a qualified destination.');
      const combined = wire.request({
        ...choice.destination.request,
        scope: { ...choice.destination.request.scope, context: { kind: 'selected', ids } },
      });
      await expect(VerifiedStructureFacts.collect(reader, combined, work)).resolves.toEqual({
        kind: 'failed',
        reason: 'incompatible-contexts',
      });
      expect(index.request.scope.context).toEqual({ kind: 'contextless' });
    },
    15_000,
  );

  it('projects and inspects a checked workflow through the bounded draft.3 reader', async () => {
    const code = WorkHandoffFixture.source();
    const { snapshot } = WorkflowBindingFixture.bind(code, WorkHandoffFixture.findings(), true);
    const workflow = snapshot.records.find(({ kind }) => kind === RecordKinds.WorkflowDefinition);
    const revision = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
    if (workflow === undefined || revision?.kind !== RecordKinds.SourceRevision)
      throw new Error('Missing workflow fixture and origin.');
    const wire = new ScopedProjectionWire();
    const request = wire.request({
      schemaVersion: scopedPins.version,
      scope: {
        snapshotId: snapshot.snapshotId,
        anchor: { kind: 'record', recordId: workflow.id },
        lens: 'workflow',
        perspective: 'workflow',
        context: { kind: 'contextless' },
        route: [],
        policyVersion: scopedPins.version,
        policyDigest: scopedPins.policyDigest,
      },
      detail: 'overview',
      mode: 'architecture',
      budget: { maxPrimary: 12, maxNodes: 24, maxEdges: 48 },
      expandedNodeIds: [],
    });
    const work = new StructureReadBudget({
      statements: 100,
      rows: 5000,
      items: 10000,
      bytes: 5_000_000,
      timeoutMs: 3000,
    });
    const reader = new InMemoryStructureFacts(snapshot, work);
    const bounded = await VerifiedStructureFacts.collect(reader, request, work);
    if (bounded.kind !== 'ready') throw new Error(bounded.reason);
    const scene = wire.scene(
      SirProjection.forScopedRequest(bounded.value, request, 'fixture').scene(request),
    );
    expect(scene).toEqual(
      wire.scene(SirProjection.forScopedRequest(snapshot, request, 'fixture').scene(request)),
    );
    if (scene.kind !== 'graph') throw new Error('Missing checked workflow.');
    const handoff = scene.edges.find(
      (edge) => edge.kind === 'relation' && edge.family === 'communication',
    );
    if (handoff === undefined) throw new Error('Missing canonical handoff.');
    expect(scene.destinations?.length).toBeGreaterThan(0);
    const inspect = {
      schemaVersion: scene.schemaVersion,
      snapshotId: snapshot.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'edge', id: handoff.id },
      section: 'overview',
    } as const;
    const selected = await VerifiedStructureSelection.collect(
      reader,
      bounded.value,
      scene,
      inspect,
      work,
    );
    if (selected.kind !== 'ready') throw new Error(selected.reason);
    const evidence = new PinnedEvidence(
      EvidenceRevisions.create(
        {
          repository: revision.repositoryIdentifier,
          revision: revision.revisionIdentifier,
        },
        [],
      ),
      { read: () => Buffer.from(code) },
    );
    expect(SirInspector.forStructure(selected.value, evidence).inspect(inspect)).toMatchObject({
      data: {
        detail: {
          kind: 'relation',
          progression: [
            { mechanism: 'handoff', handoff: { correlationKeys: ['id', "kind='index'"] } },
          ],
        },
      },
    });
  });

  it.each([1, 129])(
    'inspects admitted handoffs and keeps all %i workflow gaps',
    async (gapCount) => {
      const additionalEvidence = Array.from({ length: gapCount - 1 }, (_, index) => ({
        text: `// Further source context ${index + 1}`,
        endLine: index + 8,
      }));
      const code = [
        WorkHandoffFixture.source(),
        ...additionalEvidence.map(({ text }) => text),
      ].join('\n');
      const findings = WorkHandoffFixture.findings();
      const proposal = findings.find((finding) => finding.kind === 'workflow');
      if (proposal === undefined) throw new Error('Missing workflow fixture');
      const rejected = {
        from: 'queue',
        to: 'claim',
        basis: 'inferred',
        progression: {
          kind: 'invocation',
          witness: { ...WorkflowBindingFixture.anchor(2), kind: 'invocation' },
        },
      };
      const { snapshot } = WorkflowBindingFixture.bind(
        code,
        [
          ...findings.filter((finding) => finding !== proposal),
          {
            ...proposal,
            transitions: [
              ...proposal.transitions,
              {
                ...rejected,
                evidence: [
                  WorkflowBindingFixture.anchor(2),
                  WorkflowBindingFixture.anchor(8 + additionalEvidence.length),
                ],
              },
              ...additionalEvidence.map(({ endLine }) => ({
                ...rejected,
                evidence: [{ path, range: WorkflowBindingFixture.range(2, endLine) }],
              })),
            ],
          },
          {
            kind: 'workflow',
            id: 'dispatch',
            name: 'Dispatch a selected job',
            objective: 'Return the selected job identity.',
            basis: 'inferred',
            evidence: [WorkflowBindingFixture.anchor(7)],
            entries: ['dispatch'],
            steps: [
              {
                id: 'dispatch',
                name: 'Dispatch',
                participant: WorkflowBindingFixture.source('callable', 7),
                occurrence: WorkflowBindingFixture.anchor(7),
              },
            ],
            transitions: [],
          },
        ],
        true,
      );
      const workflows = snapshot.records.filter(
        ({ kind }) => kind === RecordKinds.WorkflowDefinition,
      );
      const workflow = workflows.find(({ descriptiveName }) => descriptiveName === proposal.name);
      const unrelated = workflows.find(
        ({ descriptiveName }) => descriptiveName === 'Dispatch a selected job',
      );
      if (workflow === undefined || unrelated === undefined) throw new Error('Missing workflows');
      const access: AccessGrant = {
        workspaceId: 'private-workspace',
        repositoryId: 'fixture:workflow',
        sessionId: 'session',
        userId: 'viewer',
        role: 'viewer',
        bootstrapMaintainer: false,
        repositoryVerifiedAt: 0,
        sessionExpiresAt: Number.MAX_SAFE_INTEGER,
      };
      const wire = new ProjectionWire();
      const remembered = new Map<string, ProjectionRequest>();
      const reads = new SirWorkspaceReads(wire, {
        find: (workspace) => (workspace === access.workspaceId ? snapshot : undefined),
        rememberScene: (_workspace, _snapshot, sceneId, request) => {
          remembered.set(sceneId, request);
        },
        sceneRequest: (_workspace, _snapshot, sceneId) => remembered.get(sceneId),
      });
      const request = wire.projectionRequest({
        schemaVersion: pins.version,
        scope: {
          snapshotId: snapshot.snapshotId,
          anchor: { kind: 'record', recordId: workflow.id },
          lens: 'workflow',
          perspective: 'workflow',
          context: { kind: 'contextless' },
          route: [],
          policyDigest: pins.policyDigest,
          policyVersion: pins.version,
        },
        detail: 'overview',
        mode: 'architecture',
        expandedNodeIds: [],
        budget: { maxPrimary: 12, maxNodes: 20, maxEdges: 24 },
      });
      const scene = await reads.project(access, request);
      if (scene?.kind !== 'graph') throw new Error('Missing workflow scene');
      const steps = scene.nodes.filter((node) => node.recordKind === RecordKinds.WorkflowStep);
      expect(steps).toHaveLength(2);
      expect(
        steps.every((step) => step.navigation.some(({ kind }) => kind === 'follow-reference')),
      ).toBe(true);
      expect(scene.edges).toHaveLength(1);
      const handoff = scene.edges.find(
        (edge) => edge.kind === 'relation' && edge.family === 'communication',
      );
      if (handoff?.kind !== 'relation') throw new Error('Missing handoff edge');
      const entry = handoff.contributions[0];
      expect(entry?.witness.kind).toBe('qualified');
      const selection = {
        schemaVersion: scene.schemaVersion,
        snapshotId: snapshot.snapshotId,
        sceneId: scene.sceneId,
        selection: { kind: 'edge', id: handoff.id },
      } as const;
      const read = () => Promise.resolve(Buffer.from(code));
      const detail = await reads.inspect(access, { ...selection, section: 'overview' }, read);
      expect(detail).toMatchObject({
        section: 'overview',
        data: {
          detail: {
            kind: 'relation',
            progression: [
              { mechanism: 'handoff', handoff: { correlationKeys: ['id', "kind='index'"] } },
            ],
          },
        },
      });
      const proof = snapshot.records.find(
        ({ kind }) => kind === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff,
      );
      if (proof === undefined) throw new Error('Missing handoff record');
      const citation = { kind: 'record', recordId: proof.id } as const;
      const response = await reads.inspect(
        access,
        { ...selection, section: 'evidence', citation, page: { offset: 0, limit: 32 } },
        read,
      );
      const claim =
        response?.section === 'evidence'
          ? response.page.entries.find(({ startLine }) => startLine === 4)
          : undefined;
      if (claim === undefined) throw new Error('Missing pinned claim citation');
      const claimSource = await reads.inspect(
        access,
        { ...selection, section: 'source', citation, evidenceId: claim.id },
        read,
      );
      expect(claimSource).toMatchObject({ section: 'source', data: { status: 'verified' } });
      const citedSite = new Set(
        snapshot.records.flatMap((record) =>
          record.kind === RecordKinds.SourceSpan &&
          record.path === path &&
          record.startLine === 2 &&
          record.endLine === 2
            ? [record.id]
            : [],
        ),
      );
      const gap = snapshot.records.find(
        (record) =>
          record.kind === RecordKinds.AnalysisGap &&
          record.reason === 'workflow-invocation-binding-not-established' &&
          record.evidenceIds.some((id) => citedSite.has(id)),
      );
      if (gap?.kind !== RecordKinds.AnalysisGap) throw new Error('Missing withheld progression');
      expect(gap.subjectId).toBe(workflow.id);
      const [rejectedSite] = gap.evidenceIds;
      if (rejectedSite === undefined) throw new Error('Missing exact rejected citation');
      expect(gap.evidenceIds).toHaveLength(1);
      const coverage = scene.coverage.find(({ subjectId }) => subjectId === workflow.id);
      const canonicalCoverage = snapshot.coverage.find(
        ({ subjectId }) => subjectId === workflow.id,
      );
      expect(coverage).toMatchObject({
        subjectId: workflow.id,
        analysis: 'semantics',
        status: 'partial',
      });
      expect(canonicalCoverage?.gapIds).toHaveLength(gapCount);
      expect(coverage?.gapIds).toHaveLength(Math.min(128, gapCount));
      if (gapCount > 128) {
        const displayed = new Set(coverage?.gapIds);
        expect(scene.disclosures).toContainEqual({
          reason: 'view-filtered',
          related: {
            kind: 'inline',
            ids: canonicalCoverage?.gapIds.filter((id) => !displayed.has(id)),
          },
        });
      }
      const root = scene.nodes.find(
        (node) => node.identity === 'primary' && node.primaryId === workflow.id,
      );
      if (root === undefined) throw new Error('Missing projected workflow');
      const selected = { ...selection, selection: { kind: 'node' as const, id: root.id } };
      const overview = await reads.inspect(access, { ...selected, section: 'overview' }, read);
      expect(overview?.section).toBe('overview');
      if (overview?.section !== 'overview') throw new Error('Missing overview');
      expect(overview.data.gapRecords).toHaveLength(Math.min(64, gapCount));
      if (gapCount === 1) {
        expect(overview.data.gapRecords).toContainEqual({
          gapId: gap.id,
          subjectId: workflow.id,
          reason: gap.reason,
        });
      } else {
        expect(overview.data.disclosures).toContainEqual({ reason: 'view-filtered' });
        const subjects: string[] = [];
        let offset: number | undefined = 0;
        while (offset !== undefined) {
          const page = await reads.inspect(
            access,
            { ...selected, section: 'subjects', page: { offset, limit: 64 } },
            read,
          );
          if (page?.section !== 'subjects') throw new Error('Missing subject page');
          for (const subject of page.page.entries) {
            if (subject.kind !== 'record' || subject.record.recordKind !== RecordKinds.AnalysisGap)
              continue;
            expect(subject.record.label).toBe(gap.reason);
            subjects.push(subject.record.id);
          }
          offset = page.page.nextOffset;
        }
        expect(subjects.toSorted()).toEqual(canonicalCoverage?.gapIds.toSorted());
      }
      expect(
        await reads.inspect(
          access,
          {
            ...selected,
            section: 'source',
            citation: { kind: 'record', recordId: gap.id },
            evidenceId: rejectedSite,
          },
          read,
        ),
      ).toMatchObject({
        data: { status: 'verified', location: { path, startLine: 2, endLine: 2 } },
      });
      const otherScene = await reads.project(access, {
        ...request,
        scope: { ...request.scope, anchor: { kind: 'record', recordId: unrelated.id } },
      });
      expect(otherScene?.coverage).toEqual([]);
      await expect(
        reads.inspect(
          { ...access, workspaceId: 'elsewhere' },
          { ...selection, section: 'overview' },
          read,
        ),
      ).resolves.toBeUndefined();
    },
  );

  it('narrows a declaration citation to the uniquely identified callable occurrence', () => {
    const code = [
      '/** Start one operation. */',
      'export function start() {',
      '  return true;',
      '}',
      'function unrelated() { return false; }',
    ].join('\n');
    const citation = { path, range: WorkflowBindingFixture.range(1, 3) };
    const participant = {
      kind: 'source',
      anchor: { ...citation, kind: 'callable', qualifiedSymbol: 'start' },
    };
    const result = WorkflowBindingFixture.bind(code, [
      {
        kind: 'workflow',
        id: 'perform-operation',
        name: 'Perform an operation',
        objective: 'Start and return an outcome.',
        basis: 'inferred',
        evidence: [citation],
        entries: ['start'],
        steps: [
          { id: 'start', name: 'Start', participant, occurrence: citation },
          {
            id: 'unrelated',
            name: 'Unrelated',
            participant,
            occurrence: WorkflowBindingFixture.anchor(5),
          },
        ],
        transitions: [],
      },
    ]);
    const steps = result.snapshot.records.filter(
      (record) => record.kind === RecordKinds.WorkflowStep,
    );
    expect(steps).toHaveLength(1);
    expect(
      result.snapshot.records.find(({ id }) => id === steps[0]?.occurrenceSpanId),
    ).toMatchObject({ kind: 'SourceSpan', path, startLine: 2, endLine: 3 });
  });

  it('uses the exposing scope of a capability and retains only verified steps and edges', () => {
    const code = [
      'export function start() { finish(); }',
      'function finish() { return true; }',
      'function unrelated() { return false; }',
    ].join('\n');
    const result = WorkflowBindingFixture.bind(code, [
      {
        kind: 'capability',
        id: 'public-start',
        name: 'Start a task',
        purpose: 'Accept work',
        basis: 'inferred',
        evidence: [WorkflowBindingFixture.anchor(1)],
        exposedBy: WorkflowBindingFixture.source('callable', 1),
        entries: [WorkflowBindingFixture.source('callable', 1).anchor],
        implementations: [WorkflowBindingFixture.source('callable', 1).anchor],
      },
      {
        kind: 'workflow',
        id: 'finish-flow',
        name: 'Complete a task',
        objective: 'Finish queued work',
        basis: 'inferred',
        evidence: [WorkflowBindingFixture.anchor(1), WorkflowBindingFixture.anchor(2)],
        scope: { kind: 'finding', id: 'public-start' },
        entries: ['start'],
        steps: [
          {
            id: 'start',
            name: 'Start',
            participant: WorkflowBindingFixture.source('callable', 1),
            occurrence: WorkflowBindingFixture.anchor(1),
          },
          {
            id: 'finish',
            name: 'Finish',
            participant: WorkflowBindingFixture.source('callable', 2),
            occurrence: WorkflowBindingFixture.anchor(2),
            outcome: WorkflowBindingFixture.anchor(3),
          },
          {
            id: 'unverified',
            name: 'Unverified',
            occurrence: WorkflowBindingFixture.anchor(2),
            participant: {
              kind: 'source',
              anchor: {
                ...WorkflowBindingFixture.anchor(2),
                kind: 'callable',
                qualifiedSymbol: 'unverified',
              },
            },
          },
        ],
        transitions: [
          {
            from: 'start',
            to: 'finish',
            basis: 'source-supported',
            evidence: [WorkflowBindingFixture.anchor(1)],
            progression: {
              kind: 'invocation',
              witness: { ...WorkflowBindingFixture.anchor(1), kind: 'invocation' },
            },
          },
          {
            from: 'finish',
            to: 'unverified',
            basis: 'inferred',
            evidence: [WorkflowBindingFixture.anchor(2)],
            progression: {
              kind: 'invocation',
              witness: { ...WorkflowBindingFixture.anchor(2), kind: 'invocation' },
            },
          },
        ],
      },
    ]);
    const exposure = result.snapshot.associations.find(
      ({ kind }) => kind === AssociationKinds.ExposesOperation,
    );
    expect(
      result.snapshot.records.find(({ kind }) => kind === RecordKinds.WorkflowDefinition),
    ).toMatchObject({ scopeId: exposure?.sourceId });
    expect(
      result.snapshot.records.filter(({ kind }) => kind === RecordKinds.WorkflowStep),
    ).toHaveLength(2);
    expect(
      result.snapshot.records.filter(({ kind }) => kind === RecordKinds.WorkflowTransition),
    ).toHaveLength(1);
    expect(result.snapshot.records).toContainEqual(
      expect.objectContaining({ kind: 'AnalysisGap', reason: 'unknown-transition-step' }),
    );
  });

  it('requires the written call reference to apply before projecting a workflow invocation', async () => {
    const code = [
      'export function start() { finish(); }',
      'function finish() { return true; }',
    ].join('\n');
    const result = WorkflowBindingFixture.bind(code, [
      {
        kind: 'workflow',
        id: 'start-flow',
        name: 'Start and finish',
        objective: 'Complete an operation.',
        basis: 'inferred',
        evidence: [WorkflowBindingFixture.anchor(1), WorkflowBindingFixture.anchor(2)],
        entries: ['start'],
        steps: [
          {
            id: 'start',
            name: 'Start',
            participant: WorkflowBindingFixture.source('callable', 1),
            occurrence: WorkflowBindingFixture.anchor(1),
          },
          {
            id: 'finish',
            name: 'Finish',
            participant: WorkflowBindingFixture.source('callable', 2),
            occurrence: WorkflowBindingFixture.anchor(2),
            outcome: WorkflowBindingFixture.anchor(2),
          },
        ],
        transitions: [
          {
            from: 'start',
            to: 'finish',
            progression: {
              kind: 'invocation',
              witness: { ...WorkflowBindingFixture.anchor(1), kind: 'invocation' },
            },
            basis: 'source-supported',
            evidence: [WorkflowBindingFixture.anchor(1), WorkflowBindingFixture.anchor(2)],
          },
        ],
      },
    ]);
    expect(result.snapshot.schemaVersion).toBe('0.1.0-draft.4');
    expect(result.snapshot.records.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(['WorkflowDefinition', 'WorkflowStep', 'WorkflowTransition']),
    );
    expect(result.dispositions).toMatchObject([{ id: 'start-flow', status: 'bound' }]);
    const snapshot = result.snapshot;
    const reference = snapshot.records.find(
      ({ kind }) => kind === RecordKinds.WrittenCallTargetReference,
    );
    const workflow = snapshot.records.find(({ kind }) => kind === RecordKinds.WorkflowDefinition);
    const revision = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
    if (!workflow || !reference || revision?.kind !== RecordKinds.SourceRevision)
      throw new Error('Missing workflow invocation fixture.');
    const contextId = 'application-reference';
    const { snapshotId: previous, ...body } = snapshot;
    const qualified = {
      ...body,
      contexts: [
        { id: contextId, kind: 'application-resolution', evidenceIds: reference.evidenceIds },
      ],
      provenance: {
        ...body.provenance,
        facts: body.provenance.facts.map((fact) =>
          fact.subjectId !== reference.id
            ? fact
            : {
                ...fact,
                supports: fact.supports.map((support) => ({ ...support, contextId })),
              },
        ),
      },
    };
    const snapshotId = CanonicalIdentity.snapshotId(qualified);
    expect(snapshotId).not.toBe(previous);
    const canonical = SirDraft.reconstruct(snapshotSchema.payload({ ...qualified, snapshotId }));
    canonical.verifyEvidence(
      { read: () => Buffer.from(code) },
      {
        repository: revision.repositoryIdentifier,
        revision: revision.revisionIdentifier,
      },
      [],
    );
    const wire = new ScopedProjectionWire();
    const contextless = wire.request({
      schemaVersion: scopedPins.version,
      scope: {
        snapshotId,
        anchor: { kind: 'record', recordId: workflow.id },
        lens: 'workflow',
        perspective: 'workflow',
        context: { kind: 'contextless' },
        route: [],
        policyVersion: scopedPins.version,
        policyDigest: scopedPins.policyDigest,
      },
      detail: 'overview',
      mode: 'architecture',
      budget: { maxPrimary: 12, maxNodes: 24, maxEdges: 48 },
      expandedNodeIds: [],
    });
    const work = new StructureReadBudget({
      statements: 400,
      rows: 5000,
      items: 10000,
      bytes: 5_000_000,
      timeoutMs: 3000,
    });
    const reader = new InMemoryStructureFacts(canonical.candidate(), work);
    const facts = await VerifiedStructureFacts.collect(reader, contextless, work);
    if (facts.kind !== 'ready') throw new Error(facts.reason);
    expect(() =>
      SirProjection.forScopedRequest(facts.value, contextless, 'fixture').scene(contextless),
    ).toThrow(ProjectionContextError);
    const selected = wire.request({
      ...contextless,
      scope: { ...contextless.scope, context: { kind: 'selected', ids: [contextId] } },
    });
    const resolved = await VerifiedStructureFacts.collect(reader, selected, work);
    if (resolved.kind !== 'ready') throw new Error(resolved.reason);
    const view = wire.scene(
      SirProjection.forScopedRequest(resolved.value, selected, 'fixture').scene(selected),
    );
    if (view.kind !== 'graph') throw new Error('Missing qualified workflow.');
    expect(view.edges).toHaveLength(1);
    expect(view.edges[0]).toMatchObject({ contributions: [{ contextIds: [contextId] }] });
  });

  it('represents a delegated invocation as two checked transitions through the real callable', () => {
    const result = WorkflowBindingFixture.bind(
      [
        'export function launch(flag: boolean) { return forward(flag); }',
        'function forward(flag: boolean) { if (flag) return finish(); return false; }',
        'function finish() { return true; }',
      ].join('\n'),
      [
        {
          kind: 'workflow',
          id: 'delegated-flow',
          basis: 'inferred',
          name: 'Delegate completion',
          objective: 'Complete when the flag permits it.',
          evidence: [
            WorkflowBindingFixture.anchor(1),
            WorkflowBindingFixture.anchor(2),
            WorkflowBindingFixture.anchor(3),
          ],
          entries: ['launch'],
          steps: [
            {
              id: 'launch',
              name: 'Launch',
              participant: WorkflowBindingFixture.source('callable', 1),
              occurrence: WorkflowBindingFixture.anchor(1),
            },
            {
              id: 'finish',
              name: 'Finish',
              participant: WorkflowBindingFixture.source('callable', 3),
              occurrence: WorkflowBindingFixture.anchor(3),
            },
          ],
          transitions: [
            {
              from: 'launch',
              to: 'finish',
              basis: 'source-supported',
              evidence: [WorkflowBindingFixture.anchor(1)],
              progression: {
                kind: 'invocation',
                witness: { ...WorkflowBindingFixture.anchor(1), kind: 'invocation' },
              },
            },
          ],
        },
      ],
    );
    const steps = result.snapshot.records.filter(
      (record) => record.kind === RecordKinds.WorkflowStep,
    );
    const mid = steps.find((step) =>
      result.snapshot.records.some(
        (record) =>
          record.id === step.participantId &&
          record.kind === RecordKinds.Callable &&
          record.callableName === 'forward',
      ),
    );
    const edges = result.snapshot.records.filter(
      (record) => record.kind === RecordKinds.WorkflowTransition,
    );
    expect(steps).toHaveLength(3);
    expect(edges).toHaveLength(2);
    expect(edges.some(({ toStepId }) => toStepId === mid?.id)).toBe(true);
    expect(
      edges.some(
        ({ fromStepId, conditionEvidenceIds }) =>
          fromStepId === mid?.id && conditionEvidenceIds.length > 0,
      ),
    ).toBe(true);
  });

  it('navigates to the writer constructed for the workflow entry', async () => {
    const code = ContextualWorkflowFixture.source();
    const { step } = ContextualWorkflowFixture;
    const attempt = (implementation: string, line: number, input = code) =>
      WorkflowBindingFixture.bind(input, ContextualWorkflowFixture.findings(implementation, line));
    const { snapshot: positive, draft } = attempt('Disk.save', 2);
    const transitions = positive.records.filter(
      (record) => record.kind === RecordKinds.WorkflowTransition,
    );
    expect(transitions).toHaveLength(3);
    const selected = positive.records.find(
      (record) =>
        record.kind === RecordKinds.TargetBinding &&
        record.bindingLevel === 'implementation' &&
        transitions.some(({ witnessId }) => witnessId === record.id),
    );
    const context = positive.contexts.find(
      ({ id, kind }) => id === selected?.contextId && kind === 'application-resolution',
    );
    const system = positive.records.find(({ kind }) => kind === RecordKinds.System);
    const definition = positive.records.find(({ kind }) => kind === RecordKinds.WorkflowDefinition);
    const revision = positive.records.find(({ id }) => id === positive.sourceRevisionId);
    if (!context || !system || !definition || revision?.kind !== RecordKinds.SourceRevision)
      throw new Error('Missing workflow fixture and origin.');
    const origin = {
      repository: revision.repositoryIdentifier,
      revision: revision.revisionIdentifier,
    };
    const source = {
      read: (_origin: typeof origin, name: string) =>
        name === path ? Buffer.from(code) : undefined,
    };
    draft.verifyEvidence(source, origin, []);
    const evidence = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
    const wire = new ScopedProjectionWire();
    const architecture = wire.request({
      schemaVersion: scopedPins.version,
      scope: {
        snapshotId: positive.snapshotId,
        anchor: { kind: 'record', recordId: system.id },
        lens: 'structure',
        perspective: 'architecture',
        context: { kind: 'contextless' },
        route: [],
        policyVersion: scopedPins.version,
        policyDigest: scopedPins.policyDigest,
      },
      detail: 'overview',
      mode: 'architecture',
      budget: { maxPrimary: 12, maxNodes: 24, maxEdges: 48 },
      expandedNodeIds: [],
    });
    const provider = new WorkspaceProjectionProvider('fixture-workflow');
    const work = new StructureReadBudget({
      statements: 400,
      rows: 5000,
      items: 10000,
      bytes: 5_000_000,
      timeoutMs: 3000,
    });
    const reader = new InMemoryStructureFacts(positive, work);
    async function project(request: typeof architecture) {
      const bounded = await VerifiedStructureFacts.collect(reader, request, work);
      if (bounded.kind !== 'ready') throw new Error(bounded.reason);
      const scene = wire.scene(
        SirProjection.forScopedRequest(bounded.value, request, 'fixture').scene(request),
      );
      expect(scene).toEqual(
        wire.scene(SirProjection.forScopedRequest(positive, request, 'fixture').scene(request)),
      );
      return { scene, facts: bounded.value };
    }

    const home = await project(architecture);
    const indexAction = provider
      .actions(home.scene)
      .find(({ destination }) => destination.request.scope.lens === 'workflow');
    const index = await project(wire.request(indexAction?.destination.request));
    const action = provider.actions(index.scene).find(({ destination }) => {
      const { anchor } = destination.request.scope;
      return anchor.kind === 'record' && anchor.recordId === definition.id;
    });
    const request = wire.request(action?.destination.request);
    expect(index.scene.request.scope.context).toEqual({ kind: 'contextless' });
    expect(request.scope.context).toEqual({ kind: 'selected', ids: [context.id] });
    expect(request.scope.route).toEqual([
      { kind: 'workflow', fromId: system.id, toId: definition.id, supportIds: [definition.id] },
    ]);
    const { scene, facts } = await project(request);
    if (scene.kind !== 'graph') throw new Error('Expected the complete workflow graph.');
    expect(
      scene.nodes
        .filter(({ recordKind }) => recordKind === RecordKinds.WorkflowStep)
        .map(({ label }) => label)
        .sort(),
    ).toEqual(['Command.persist', 'Disk.save', 'run', 'write']);
    expect(scene.edges).toHaveLength(3);
    const edge = scene.edges.find(
      (candidate) =>
        candidate.kind === 'relation' &&
        candidate.contributions.some(({ contextIds }) => contextIds.includes(context.id)),
    );
    const transition = transitions.find(({ contextId }) => contextId === context.id);
    if (!edge || !transition) throw new Error('Expected the contextual invocation.');
    const binding = {
      schemaVersion: scene.schemaVersion,
      snapshotId: positive.snapshotId,
      sceneId: scene.sceneId,
      selection: { kind: 'edge', id: edge.id },
    } as const;
    const citation = { kind: 'record', recordId: transition.id } as const;
    const evidenceRequest = {
      ...binding,
      section: 'evidence',
      citation,
      page: { offset: 0, limit: 8 },
    } as const;
    const inspected = await VerifiedStructureSelection.collect(
      reader,
      facts,
      scene,
      evidenceRequest,
      work,
    );
    if (inspected.kind !== 'ready') throw new Error(inspected.reason);
    const response = SirInspector.forStructure(inspected.value, evidence).inspect(evidenceRequest);
    if (response.section !== 'evidence') throw new Error('Expected workflow citations.');
    const occurrence = response.page.entries.find(({ startLine }) => startLine === 7);
    expect(occurrence).toMatchObject({ path, startLine: 7, revisionIdentifier: origin.revision });
    if (!occurrence) throw new Error('Missing workflow transition evidence.');
    const sourceRequest = {
      ...binding,
      section: 'source',
      citation,
      evidenceId: occurrence.id,
    } as const;
    const located = await VerifiedStructureSelection.collect(
      reader,
      facts,
      scene,
      sourceRequest,
      work,
    );
    if (located.kind !== 'ready') throw new Error(located.reason);
    const answered = SirInspector.forStructure(located.value, evidence).inspect(sourceRequest);
    expect(answered).toMatchObject({
      context: { kind: 'selected', ids: [context.id] },
      data: { status: 'verified' },
    });
    if (answered.section !== 'source' || answered.data.status !== 'verified')
      throw new Error('Expected the checked invocation excerpt.');
    expect(answered.data.excerpt).toContain('this.deps.storage.save()');
    const simulated = positive.records.find(
      (record) => record.kind === RecordKinds.SourceSpan && record.startLine === 18,
    );
    if (!simulated) throw new Error('Missing source for the other entry point.');
    await expect(
      VerifiedStructureSelection.collect(
        reader,
        facts,
        scene,
        { ...sourceRequest, evidenceId: simulated.id },
        work,
      ),
    ).resolves.toEqual({ kind: 'failed', reason: 'invalid-selection' });
    const other = positive.contexts.find(({ id }) => id !== context.id);
    if (!other) throw new Error('Missing the simulated entry context.');
    for (const contextSelection of [
      { kind: 'contextless' } as const,
      { kind: 'selected', ids: [other.id] } as const,
    ]) {
      const refused = wire.request({
        ...request,
        scope: { ...request.scope, context: contextSelection },
      });
      expect(() =>
        SirProjection.forScopedRequest(positive, refused, 'fixture').scene(refused),
      ).toThrow(ProjectionContextError);
    }
    const incompatible = wire.request({
      ...request,
      scope: { ...request.scope, context: { kind: 'selected', ids: [context.id, other.id] } },
    });
    await expect(VerifiedStructureFacts.collect(reader, incompatible, work)).resolves.toEqual({
      kind: 'failed',
      reason: 'incompatible-contexts',
    });
    const invocation = (id: string, name: string, line: number) => ({
      id,
      kind: 'qualified-relationship',
      basis: 'source-supported',
      evidence: [WorkflowBindingFixture.anchor(7), WorkflowBindingFixture.anchor(line)],
      relationship: {
        kind: 'invokes',
        source: step('persist', 'Command.persist', 7).participant,
        target: step(id, name, line).participant,
        callOrRegistration: WorkflowBindingFixture.anchor(7),
      },
    });
    const qualified = WorkflowBindingFixture.bind(code, [
      invocation('concrete', 'Disk.save', 2),
      invocation('declared', 'Storage.save', 1),
    ]);
    expect(qualified.dispositions).toMatchObject([
      { id: 'concrete', status: 'withheld' },
      { id: 'declared', status: 'bound' },
    ]);
    const declared = qualified.dispositions.find(({ id }) => id === 'declared');
    if (declared?.status !== 'bound') throw new Error('Expected the declared target binding');
    expect(qualified.snapshot.records.find(({ id }) => id === declared.recordId)).toMatchObject({
      kind: 'TargetBinding',
      bindingLevel: 'declared',
    });
    expect(
      attempt('Memory.save', 3).snapshot.records.filter(
        (record) => record.kind === RecordKinds.WorkflowTransition,
      ),
    ).toHaveLength(2);
    const reassigned = code.replace(
      'const services = await diskServices();',
      'const services = await diskServices(); services.command = (await memoryServices()).command;',
    );
    expect(
      attempt('Disk.save', 2, reassigned).snapshot.records.filter(
        (record) => record.kind === RecordKinds.WorkflowTransition,
      ),
    ).toHaveLength(2);
  }, 15_000);

  it('retains repeated participation, parallel invocation and a workflow cycle', () => {
    const code = [
      '  export function first(flag: boolean) {',
      '  if (flag) second();',
      '  second();',
      '}',
      'function second() {',
      '  first(false);',
      '}',
    ].join('\n');
    const bound = (name: string, from: number, to: number) => ({
      kind: 'source',
      anchor: {
        path,
        kind: 'callable',
        qualifiedSymbol: name,
        range: WorkflowBindingFixture.range(from, to),
      },
    });
    const edge = (from: string, to: string, line: number) => ({
      from,
      to,
      basis: 'source-supported',
      evidence: [WorkflowBindingFixture.anchor(line)],
      progression: {
        kind: 'invocation',
        witness: { ...WorkflowBindingFixture.anchor(line), kind: 'invocation' },
      },
    });
    const result = WorkflowBindingFixture.bind(code, [
      {
        kind: 'workflow',
        id: 'dispatch',
        name: 'Dispatch entries',
        objective: 'Dispatch a request.',
        basis: 'inferred',
        evidence: [WorkflowBindingFixture.anchor(1), WorkflowBindingFixture.anchor(5)],
        entries: ['first'],
        steps: [
          {
            id: 'first',
            name: 'Begin',
            participant: bound('first', 1, 4),
            occurrence: WorkflowBindingFixture.anchor(1),
          },
          {
            id: 'second',
            name: 'First request',
            participant: bound('second', 5, 7),
            occurrence: WorkflowBindingFixture.anchor(2),
          },
          {
            id: 'repeated',
            name: 'Second request',
            participant: bound('second', 5, 7),
            occurrence: WorkflowBindingFixture.anchor(3),
          },
          {
            id: 'common',
            name: 'Resolve a request',
            participant: bound('second', 5, 7),
            occurrence: WorkflowBindingFixture.anchor(5),
          },
        ],
        transitions: [
          edge('first', 'second', 2),
          edge('first', 'second', 3),
          edge('first', 'repeated', 3),
          edge('first', 'common', 2),
          edge('first', 'common', 3),
          edge('common', 'first', 6),
        ],
      },
    ]);
    const steps = result.snapshot.records.filter(
      (record) => record.kind === RecordKinds.WorkflowStep,
    );
    const transitions = result.snapshot.records.filter(
      (record) => record.kind === RecordKinds.WorkflowTransition,
    );
    expect(steps).toHaveLength(4);
    expect(new Set(steps.map(({ participantId }) => participantId)).size).toBe(2);
    expect(transitions).toHaveLength(5);
    expect(transitions.some(({ conditionEvidenceIds }) => conditionEvidenceIds.length > 0)).toBe(
      true,
    );
    expect(
      transitions.some((edge) =>
        transitions.some(
          (other) => edge.fromStepId === other.toStepId && edge.toStepId === other.fromStepId,
        ),
      ),
    ).toBe(true);
    const definition = result.snapshot.records.find(
      ({ kind }) => kind === RecordKinds.WorkflowDefinition,
    );
    if (definition === undefined) throw new Error('Missing workflow');
    const wire = new ProjectionWire();
    const request = wire.projectionRequest({
      schemaVersion: pins.version,
      scope: {
        snapshotId: result.snapshot.snapshotId,
        anchor: { kind: 'record', recordId: definition.id },
        lens: 'workflow',
        perspective: 'workflow',
        context: { kind: 'contextless' },
        route: [],
        policyDigest: pins.policyDigest,
        policyVersion: pins.version,
      },
      detail: 'overview',
      mode: 'architecture',
      expandedNodeIds: [],
      budget: { maxPrimary: 12, maxNodes: 20, maxEdges: 24 },
    });
    const projection = new SirProjection(result.snapshot, 'fixture');
    const scene = wire.scene(projection.scene(request));
    if (scene.kind !== 'graph') throw new Error('Missing workflow graph');
    const identified = scene.edges.filter((candidate) => candidate.kind === 'relation');
    expect(new Set(identified.map(({ id }) => id)).size).toBe(5);
    expect(
      identified.some((first) =>
        identified.some(
          (second) =>
            first.id !== second.id &&
            first.sourceNodeId === second.sourceNodeId &&
            first.targetNodeId === second.targetNodeId,
        ),
      ),
    ).toBe(true);
    const bounded = wire.scene(
      projection.scene({ ...request, budget: { ...request.budget, maxEdges: 1 } }),
    );
    expect(bounded).toMatchObject({ kind: 'member-list', reason: 'budget' });
  });

  it.each([
    ['matching work', WorkHandoffFixture.claim, 'claimed.id', true],
    [
      'different work',
      WorkHandoffFixture.claim.replace("'index'", "'report'"),
      'claimed.id',
      false,
    ],
    ['reporting read', "SELECT id FROM jobs WHERE kind = 'index'", 'claimed.id', false],
    ['unrelated dispatch', WorkHandoffFixture.claim, "'constant'", false],
  ])(
    'tests correlation for %s without asserting a runtime work item',
    (_label, query, argument, expected) => {
      const result = WorkflowBindingFixture.bind(
        WorkHandoffFixture.source(query, argument),
        WorkHandoffFixture.findings(),
        true,
      );
      const kinds: readonly string[] = result.snapshot.records.map(({ kind }) => kind);
      expect(kinds.includes(RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff)).toBe(expected);
      expect(kinds.includes('WorkflowDefinition')).toBe(true);
      expect(kinds.includes('WorkflowTransition')).toBe(expected);
      expect(kinds.includes(RecordKinds.BackgroundWorkAndEvents.WorkItem)).toBe(false);
      expect(kinds.includes(RecordKinds.BackgroundWorkAndEvents.WorkerBinding)).toBe(false);
      const { coverage, records, sourceRevisionId } = result.snapshot;
      const specialist = coverage.filter(
        ({ analysis }) => analysis === 'background_work_and_events',
      );
      if (expected) {
        const handoff = records.find(
          ({ kind }) => kind === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff,
        );
        expect(specialist).toEqual([
          {
            subjectId: handoff?.id,
            analysis: 'background_work_and_events',
            status: 'complete',
            gapIds: [],
          },
        ]);
      } else {
        const revisionGaps = coverage.find(
          ({ analysis, subjectId }) => analysis === 'semantics' && subjectId === sourceRevisionId,
        )?.gapIds;
        const [assessment] = specialist;
        expect(assessment).toMatchObject({ subjectId: sourceRevisionId, status: 'partial' });
        expect(assessment?.gapIds).toHaveLength(1);
        const [gapId] = assessment?.gapIds ?? [];
        expect(revisionGaps).toContain(gapId);
        const gap = records.find(({ id }) => id === gapId);
        expect(gap).toMatchObject({
          kind: 'AnalysisGap',
          subjectId: sourceRevisionId,
          reason: result.dispositions.find((disposition) => disposition.status === 'withheld')
            ?.reason,
        });
        expect(gap?.evidenceIds.length).toBeGreaterThan(0);
      }
    },
  );
});
