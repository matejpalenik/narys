import { describe, expect, it } from 'vitest';
import type { ProjectionRequest } from '@narys/projection/model';
import pins from '@narys/projection/policy-pins.json';
import type { AccessGrant } from '@narys/workspace/architecture/application/workspace-access';
import { SirProjection } from '@narys/projection/engine';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptSqlHandoffs } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sql-handoffs';
import { ProjectionWire } from '@narys/projection/wire';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { WorkHandoffFixture } from '../support/work-handoff-fixture';

const path = WorkHandoffFixture.path;
const start = '2026-12-05T00:00:00.000Z';
const range = (startLine: number, endLine = startLine) => ({
  kind: 'lines' as const,
  startLine,
  endLine,
});
const anchor = (line: number) => ({ path, range: range(line) });
const source = (kind: 'invocation' | 'callable', line: number) => ({
  kind: 'source',
  anchor: { ...anchor(line), kind },
});

function bind(code: string, findings: readonly unknown[], background = false) {
  const bytes = Buffer.from(code);
  const origin = { repository: 'fixture:workflow', revision: CanonicalIdentity.sha256(bytes) };
  const structure = new TypeScriptSirAnalysis()
    .extract({ origin, files: [{ path, bytes }], startedAt: start })
    .candidate();
  const identity = {
    runId: 'offline/workflow',
    federationSha256: structure.ontology.federationSha256,
  };
  const raw = Buffer.from(
    JSON.stringify({
      ...identity,
      version: 'narys-semantic-findings/v1',
      ontologySelection: [
        { module: 'software', applicability: 'applicable', evidence: [anchor(1)] },
        ...(background
          ? [
              {
                module: 'background_work_and_events',
                applicability: 'applicable',
                evidence: [anchor(2)],
              },
            ]
          : []),
      ],
      findings,
    }),
  );
  const pinned = {
    read: (_origin: typeof origin, name: string) => (name === path ? bytes : undefined),
  };
  const result = new SemanticBindingService({
    origin,
    structure,
    source: pinned,
    workflowEvidence: new TypeScriptSqlHandoffs(origin, pinned),
    producer: {
      id: 'offline-workflow',
      producer: 'codex',
      producerVersion: 'fixture',
      startedAt: start,
      inputSha256: CanonicalIdentity.sha256(raw),
    },
  }).bind(SemanticFindingsContract.decode(raw, identity));
  return { ...result, snapshot: new SirSnapshotSchema().payload(result.draft.candidate()) };
}

describe('canonical workflow binding', () => {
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
      const proposal = findings.find((finding) => finding.transitions !== undefined);
      if (proposal?.transitions === undefined) throw new Error('Missing workflow fixture');
      const rejected = {
        from: 'queue',
        to: 'claim',
        basis: 'inferred',
        progression: { kind: 'invocation', witness: { ...anchor(2), kind: 'invocation' } },
      };
      const { snapshot } = bind(
        code,
        [
          ...findings.filter((finding) => finding !== proposal),
          {
            ...proposal,
            transitions: [
              ...proposal.transitions,
              { ...rejected, evidence: [anchor(2), anchor(8 + additionalEvidence.length)] },
              ...additionalEvidence.map(({ endLine }) => ({
                ...rejected,
                evidence: [{ path, range: range(2, endLine) }],
              })),
            ],
          },
          {
            kind: 'workflow',
            id: 'dispatch',
            name: 'Dispatch a selected job',
            objective: 'Return the selected job identity.',
            basis: 'inferred',
            evidence: [anchor(7)],
            entries: ['dispatch'],
            steps: [
              {
                id: 'dispatch',
                name: 'Dispatch',
                participant: source('callable', 7),
                occurrence: anchor(7),
              },
            ],
            transitions: [],
          },
        ],
        true,
      );
      const workflows = snapshot.records.filter(({ kind }) => kind === 'WorkflowDefinition');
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
        rememberScene: (_workspace, _snapshot, sceneId, request) =>
          remembered.set(sceneId, request),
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
      const steps = scene.nodes.filter((node) => node.recordKind === 'WorkflowStep');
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
        ({ kind }) => kind === 'background_work_and_events.StaticWorkHandoff',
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
          record.kind === 'SourceSpan' &&
          record.path === path &&
          record.startLine === 2 &&
          record.endLine === 2
            ? [record.id]
            : [],
        ),
      );
      const gap = snapshot.records.find(
        (record) =>
          record.kind === 'AnalysisGap' &&
          record.reason === 'workflow-invocation-binding-not-established' &&
          record.evidenceIds.some((id) => citedSite.has(id)),
      );
      if (gap?.kind !== 'AnalysisGap') throw new Error('Missing withheld progression');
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
            if (subject.kind !== 'record' || subject.record.recordKind !== 'AnalysisGap') continue;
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
    const citation = { path, range: range(1, 3) };
    const participant = {
      kind: 'source',
      anchor: { ...citation, kind: 'callable', qualifiedSymbol: 'start' },
    };
    const result = bind(code, [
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
          { id: 'unrelated', name: 'Unrelated', participant, occurrence: anchor(5) },
        ],
        transitions: [],
      },
    ]);
    const steps = result.snapshot.records.filter((record) => record.kind === 'WorkflowStep');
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
    const result = bind(code, [
      {
        kind: 'capability',
        id: 'public-start',
        name: 'Start a task',
        purpose: 'Accept work',
        basis: 'inferred',
        evidence: [anchor(1)],
        exposedBy: source('callable', 1),
        entries: [source('callable', 1).anchor],
        implementations: [source('callable', 1).anchor],
      },
      {
        kind: 'workflow',
        id: 'finish-flow',
        name: 'Complete a task',
        objective: 'Finish queued work',
        basis: 'inferred',
        evidence: [anchor(1), anchor(2)],
        scope: { kind: 'finding', id: 'public-start' },
        entries: ['start'],
        steps: [
          { id: 'start', name: 'Start', participant: source('callable', 1), occurrence: anchor(1) },
          {
            id: 'finish',
            name: 'Finish',
            participant: source('callable', 2),
            occurrence: anchor(2),
            outcome: anchor(3),
          },
          {
            id: 'unverified',
            name: 'Unverified',
            occurrence: anchor(2),
            participant: {
              kind: 'source',
              anchor: { ...anchor(2), kind: 'callable', qualifiedSymbol: 'unverified' },
            },
          },
        ],
        transitions: [
          {
            from: 'start',
            to: 'finish',
            basis: 'source-supported',
            evidence: [anchor(1)],
            progression: { kind: 'invocation', witness: { ...anchor(1), kind: 'invocation' } },
          },
          {
            from: 'finish',
            to: 'unverified',
            basis: 'inferred',
            evidence: [anchor(2)],
            progression: { kind: 'invocation', witness: { ...anchor(2), kind: 'invocation' } },
          },
        ],
      },
    ]);
    const exposure = result.snapshot.associations.find(({ kind }) => kind === 'ExposesOperation');
    expect(result.snapshot.records.find(({ kind }) => kind === 'WorkflowDefinition')).toMatchObject(
      { scopeId: exposure?.sourceId },
    );
    expect(result.snapshot.records.filter(({ kind }) => kind === 'WorkflowStep')).toHaveLength(2);
    expect(
      result.snapshot.records.filter(({ kind }) => kind === 'WorkflowTransition'),
    ).toHaveLength(1);
    expect(result.snapshot.records).toContainEqual(
      expect.objectContaining({ kind: 'AnalysisGap', reason: 'unknown-transition-step' }),
    );
  });

  it('uses a compiler-declared invocation to connect distinct workflow participants', () => {
    const code = [
      'export function start() { finish(); }',
      'function finish() { return true; }',
    ].join('\n');
    const result = bind(code, [
      {
        kind: 'workflow',
        id: 'start-flow',
        name: 'Start and finish',
        objective: 'Complete an operation.',
        basis: 'inferred',
        evidence: [anchor(1), anchor(2)],
        entries: ['start'],
        steps: [
          { id: 'start', name: 'Start', participant: source('callable', 1), occurrence: anchor(1) },
          {
            id: 'finish',
            name: 'Finish',
            participant: source('callable', 2),
            occurrence: anchor(2),
            outcome: anchor(2),
          },
        ],
        transitions: [
          {
            from: 'start',
            to: 'finish',
            progression: { kind: 'invocation', witness: { ...anchor(1), kind: 'invocation' } },
            basis: 'source-supported',
            evidence: [anchor(1), anchor(2)],
          },
        ],
      },
    ]);
    expect(result.snapshot.schemaVersion).toBe('0.1.0-draft.4');
    expect(result.snapshot.records.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(['WorkflowDefinition', 'WorkflowStep', 'WorkflowTransition']),
    );
    expect(result.dispositions).toMatchObject([{ id: 'start-flow', status: 'bound' }]);
  });

  it('represents a delegated invocation as two checked transitions through the real callable', () => {
    const result = bind(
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
          evidence: [anchor(1), anchor(2), anchor(3)],
          entries: ['launch'],
          steps: [
            {
              id: 'launch',
              name: 'Launch',
              participant: source('callable', 1),
              occurrence: anchor(1),
            },
            {
              id: 'finish',
              name: 'Finish',
              participant: source('callable', 3),
              occurrence: anchor(3),
            },
          ],
          transitions: [
            {
              from: 'launch',
              to: 'finish',
              basis: 'source-supported',
              evidence: [anchor(1)],
              progression: { kind: 'invocation', witness: { ...anchor(1), kind: 'invocation' } },
            },
          ],
        },
      ],
    );
    const steps = result.snapshot.records.filter((record) => record.kind === 'WorkflowStep');
    const mid = steps.find((step) =>
      result.snapshot.records.some(
        (record) =>
          record.id === step.participantId &&
          record.kind === 'Callable' &&
          record.callableName === 'forward',
      ),
    );
    const edges = result.snapshot.records.filter((record) => record.kind === 'WorkflowTransition');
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

  it('uses the writer constructed by the entry factory for an interface invocation', () => {
    const code = [
      'interface Storage { save(): string; }',
      'class Disk implements Storage { save() { return "disk"; } }',
      'class Memory implements Storage { save() { return "memory"; } }',
      'class Command {',
      '  constructor(private readonly deps: { readonly storage: Storage }) {}',
      '  run() { return this.persist(); }',
      '  private persist() { return this.deps.storage.save(); }',
      '}',
      'async function diskServices() {',
      '  const writer = new Disk();',
      '  return { command: new Command({ storage: writer }) };',
      '}',
      'async function memoryServices() { return { command: new Command({ storage: new Memory() }) }; }',
      'export async function write() {',
      '  const services = await diskServices();',
      '  return services.command.run();',
      '}',
      'export async function simulate() {',
      '  const services = await memoryServices();',
      '  return services.command.run();',
      '}',
    ].join('\n');
    const step = (id: string, name: string, line: number) => ({
      id,
      name,
      participant: {
        kind: 'source',
        anchor: { ...anchor(line), kind: 'callable', qualifiedSymbol: name },
      },
      occurrence: anchor(line),
    });
    const attempt = (implementation: string, line: number, input = code) =>
      bind(input, [
        {
          kind: 'workflow',
          id: 'save',
          name: 'Write',
          objective: 'Persist a value.',
          basis: 'inferred',
          evidence: [anchor(14), anchor(7), anchor(line)],
          entries: ['write'],
          steps: [
            step('write', 'write', 14),
            step('persist', 'Command.persist', 7),
            step('save', implementation, line),
          ],
          transitions: [
            {
              from: 'write',
              to: 'persist',
              basis: 'source-supported',
              evidence: [anchor(16)],
              progression: { kind: 'invocation', witness: { ...anchor(16), kind: 'invocation' } },
            },
            {
              from: 'persist',
              to: 'save',
              basis: 'source-supported',
              evidence: [anchor(7)],
              progression: { kind: 'invocation', witness: { ...anchor(7), kind: 'invocation' } },
            },
          ],
        },
      ]);
    const positive = attempt('Disk.save', 2).snapshot;
    const transitions = positive.records.filter((record) => record.kind === 'WorkflowTransition');
    expect(transitions).toHaveLength(3);
    const selected = positive.records.find(
      (record) =>
        record.kind === 'TargetBinding' &&
        record.bindingLevel === 'implementation' &&
        transitions.some(({ witnessId }) => witnessId === record.id),
    );
    expect(selected?.contextId).toBeDefined();
    expect(
      positive.contexts.some(
        ({ id, kind }) => id === selected?.contextId && kind === 'application-resolution',
      ),
    ).toBe(true);
    const invocation = (id: string, name: string, line: number) => ({
      id,
      kind: 'qualified-relationship',
      basis: 'source-supported',
      evidence: [anchor(7), anchor(line)],
      relationship: {
        kind: 'invokes',
        source: step('persist', 'Command.persist', 7).participant,
        target: step(id, name, line).participant,
        callOrRegistration: anchor(7),
      },
    });
    const qualified = bind(code, [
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
        (record) => record.kind === 'WorkflowTransition',
      ),
    ).toHaveLength(2);
    const reassigned = code.replace(
      'const services = await diskServices();',
      'const services = await diskServices(); services.command = (await memoryServices()).command;',
    );
    expect(
      attempt('Disk.save', 2, reassigned).snapshot.records.filter(
        (record) => record.kind === 'WorkflowTransition',
      ),
    ).toHaveLength(2);
  });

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
      anchor: { path, kind: 'callable', qualifiedSymbol: name, range: range(from, to) },
    });
    const edge = (from: string, to: string, line: number) => ({
      from,
      to,
      basis: 'source-supported',
      evidence: [anchor(line)],
      progression: { kind: 'invocation', witness: { ...anchor(line), kind: 'invocation' } },
    });
    const result = bind(code, [
      {
        kind: 'workflow',
        id: 'dispatch',
        name: 'Dispatch entries',
        objective: 'Dispatch a request.',
        basis: 'inferred',
        evidence: [anchor(1), anchor(5)],
        entries: ['first'],
        steps: [
          { id: 'first', name: 'Begin', participant: bound('first', 1, 4), occurrence: anchor(1) },
          {
            id: 'second',
            name: 'First request',
            participant: bound('second', 5, 7),
            occurrence: anchor(2),
          },
          {
            id: 'repeated',
            name: 'Second request',
            participant: bound('second', 5, 7),
            occurrence: anchor(3),
          },
          {
            id: 'common',
            name: 'Resolve a request',
            participant: bound('second', 5, 7),
            occurrence: anchor(5),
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
    const steps = result.snapshot.records.filter((record) => record.kind === 'WorkflowStep');
    const transitions = result.snapshot.records.filter(
      (record) => record.kind === 'WorkflowTransition',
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
    const definition = result.snapshot.records.find(({ kind }) => kind === 'WorkflowDefinition');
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
      const result = bind(
        WorkHandoffFixture.source(query, argument),
        WorkHandoffFixture.findings(),
        true,
      );
      const kinds: readonly string[] = result.snapshot.records.map(({ kind }) => kind);
      expect(kinds.includes('background_work_and_events.StaticWorkHandoff')).toBe(expected);
      expect(kinds.includes('WorkflowDefinition')).toBe(true);
      expect(kinds.includes('WorkflowTransition')).toBe(expected);
      expect(kinds.includes('background_work_and_events.WorkItem')).toBe(false);
      expect(kinds.includes('background_work_and_events.WorkerBinding')).toBe(false);
      const { coverage, records, sourceRevisionId } = result.snapshot;
      const specialist = coverage.filter(
        ({ analysis }) => analysis === 'background_work_and_events',
      );
      if (expected) {
        const handoff = records.find(
          ({ kind }) => kind === 'background_work_and_events.StaticWorkHandoff',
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
