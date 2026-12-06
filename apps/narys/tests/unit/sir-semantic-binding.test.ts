import { describe, expect, it } from 'vitest';
import { SemanticBindingService } from '../../../worker/src/feature/semantic-model/application/semantic-binding';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/workspace/semantic-model/domain/sir-draft';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SemanticFindingsContract } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const origin = { repository: 'fixture:service', revision: 'fixed-source' };
const files = new Map([
  [
    'queue.ts',
    Buffer.from('export function put() {\n  const attempts = 0;\n  return attempts;\n}\n'),
  ],
  [
    'start.ts',
    Buffer.from(
      'import { put } from "./queue.js";\nexport function submit() {\n  return put();\n}\nexport function retry() {\n  return put();\n}\nexport function twice() { return put() + put(); }\n',
    ),
  ],
  [
    'worker.ts',
    Buffer.from(
      [
        'class Worker {',
        '  run() { return true; }',
        '  debug() { return false; }',
        '}',
        'export function launch() { return new Worker().run(); }',
      ].join('\n'),
    ),
  ],
]);
const candidate = new TypeScriptSirAnalysis()
  .extract({
    origin,
    files: [...files].map(([path, bytes]) => ({ path, bytes })),
    startedAt: '2026-12-05T00:00:00Z',
  })
  .candidate();
const attempt = { runId: 'offline/bind', federationSha256: candidate.ontology.federationSha256 };
const producer = {
  id: 'semantic-run',
  producer: 'codex',
  producerVersion: 'offline-fixture',
  startedAt: '2026-12-05T00:00:00Z',
  inputSha256: CanonicalIdentity.sha256('semantic artifact'),
};

function lines(path: string, startLine: number, endLine = startLine) {
  return { path, range: { kind: 'lines' as const, startLine, endLine } };
}
const queue = { ...lines('queue.ts', 1, 4), kind: 'callable', qualifiedSymbol: 'put' };
const submit = { ...lines('start.ts', 2, 4), kind: 'callable', qualifiedSymbol: 'submit' };
const retry = { ...lines('start.ts', 5, 7), kind: 'callable', qualifiedSymbol: 'retry' };
const owners = [queue, submit, retry].map((anchor) => ({ anchor, role: 'owner' }));
const support = { basis: 'source-supported', evidence: [lines('queue.ts', 2)] };
const source = { read: (_origin: typeof origin, path: string) => files.get(path) };
const invocation = {
  id: 'submit-queue',
  kind: 'qualified-relationship',
  basis: 'source-supported',
  evidence: [lines('start.ts', 3)],
  relationship: {
    kind: 'invokes',
    source: { kind: 'source', anchor: submit },
    target: { kind: 'source', anchor: queue },
    callOrRegistration: lines('start.ts', 3),
  },
};

function bind(findings: readonly unknown[]) {
  const artifact = SemanticFindingsContract.decode(
    Buffer.from(
      JSON.stringify({
        ...attempt,
        version: 'narys-semantic-findings/v1',
        ontologySelection: [
          { module: 'software', applicability: 'applicable', evidence: [lines('queue.ts', 1)] },
        ],
        findings,
      }),
    ),
    attempt,
  );
  return new SemanticBindingService({ origin, structure: candidate, source, producer }).bind(
    artifact,
  );
}

describe('canonical knowledge contributed by source findings', () => {
  it('corroborates the existing invocation facts and preserves the compiler records', () => {
    const result = bind([invocation]);
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    const submitCallable = candidate.records.find(
      (record) => record.kind === 'Callable' && record.callableName === 'submit',
    );
    const call = candidate.records.find(
      (record) => record.kind === 'CallSite' && record.callerId === submitCallable?.id,
    );
    if (call?.kind !== 'CallSite') throw new Error('Expected the compiled invocation');
    const target = candidate.records.find(
      (record) => record.kind === 'TargetBinding' && call.applicableBindingIds.includes(record.id),
    );
    if (target?.kind !== 'TargetBinding') throw new Error('Expected the compiled target');
    expect(result.dispositions).toEqual([
      { id: invocation.id, status: 'bound', recordId: target.id },
    ]);
    const computational = ({ kind }: { kind: string }) =>
      kind === 'CallSite' || kind === 'TargetBinding';
    expect(snapshot.records.filter(computational)).toEqual(candidate.records.filter(computational));
    const corroborated = snapshot.provenance.facts.filter(({ supports }) =>
      supports.some(({ runId }) => runId === producer.id),
    );
    expect(corroborated).toHaveLength(2);
    expect(corroborated.map(({ subjectId, object }) => [subjectId, object])).toEqual(
      expect.arrayContaining([
        [call.id, { kind: 'iri', value: target.id }],
        [target.id, { kind: 'iri', value: target.callableId }],
      ]),
    );
    for (const { supports } of corroborated) {
      expect(supports.some(({ basis }) => basis === 'deterministic')).toBe(true);
      expect(supports.find(({ runId }) => runId === producer.id)?.evidenceIds).toEqual(
        expect.arrayContaining([...call.evidenceIds, ...target.evidenceIds]),
      );
    }
    expect(bind([{ ...invocation, id: 'reported-again' }]).draft.candidate().snapshotId).toBe(
      snapshot.snapshotId,
    );
  });

  it('connects capability references through their exact compiled implementations', () => {
    const capability = (id: string, method: typeof submit) => ({
      ...support,
      kind: 'capability',
      id,
      name: id,
      purpose: 'Handle a call.',
      exposedBy: { kind: 'source', anchor: method },
      entries: [method],
      implementations: [method],
    });
    const proposal = {
      ...invocation,
      relationship: {
        ...invocation.relationship,
        source: { kind: 'finding', id: 'submit' },
        target: { kind: 'finding', id: 'queue' },
      },
    };
    const result = bind([proposal, capability('submit', submit), capability('queue', queue)]);
    expect(result.dispositions.every(({ status }) => status === 'bound')).toBe(true);
    const target = result.dispositions.find(({ id }) => id === proposal.id);
    expect(target).toEqual(bind([invocation]).dispositions[0]);
    const mismatched = bind([proposal, capability('submit', retry), capability('queue', queue)]);
    expect(mismatched.dispositions.find(({ id }) => id === proposal.id)).toMatchObject({
      status: 'withheld',
    });
  });

  it.each([
    ['a citation from another caller', { callOrRegistration: lines('start.ts', 6) }],
    ['a different callable target', { target: { kind: 'source', anchor: retry } }],
    [
      'two calls on the cited line',
      {
        source: {
          kind: 'source',
          anchor: { ...lines('start.ts', 8), kind: 'callable', qualifiedSymbol: 'twice' },
        },
        callOrRegistration: lines('start.ts', 8),
      },
    ],
  ])('withholds qualified invocations with %s', (_description, change) => {
    const result = bind([
      { ...invocation, relationship: { ...invocation.relationship, ...change } },
    ]);
    expect(result.dispositions).toMatchObject([{ id: invocation.id, status: 'withheld' }]);
    const compilerFacts = new Set(candidate.provenance.facts.map(({ subjectId }) => subjectId));
    expect(
      result.draft
        .candidate()
        .provenance.facts.some(
          ({ subjectId, supports }) =>
            compilerFacts.has(subjectId) && supports.some(({ runId }) => runId === producer.id),
        ),
    ).toBe(false);
  });

  it('links a class implementation to the evidenced method reached from the capability entry', () => {
    const launch = { ...lines('worker.ts', 5), kind: 'callable', qualifiedSymbol: 'launch' };
    const finding = {
      basis: 'source-supported',
      kind: 'capability',
      id: 'launch',
      name: 'Run work',
      purpose: 'Invoke the work handler.',
      exposedBy: { kind: 'source', anchor: launch },
      entries: [launch],
      implementations: [{ ...lines('worker.ts', 1, 4), kind: 'class', qualifiedSymbol: 'Worker' }],
      evidence: [lines('worker.ts', 2)],
    };
    const snapshot = new SirSnapshotSchema().payload(bind([finding]).draft.candidate());
    const implementation = snapshot.associations.find(({ kind }) => kind === 'ImplementedBy');
    expect(snapshot.records.find(({ id }) => id === implementation?.targetId)).toMatchObject({
      kind: 'Callable',
      callableName: 'run',
    });
    expect(bind([{ ...finding, evidence: [lines('worker.ts', 3)] }]).dispositions).toMatchObject([
      { status: 'withheld' },
    ]);
  });

  it('binds forward references, multi-file ownership, and distinct entries with shared implementations', () => {
    const responsibility = {
      ...support,
      kind: 'responsibility',
      id: 'queue',
      name: 'Queue jobs',
      purpose: 'Accept work',
      members: owners,
    };
    const capability = {
      ...support,
      kind: 'capability',
      id: 'submit',
      name: 'Start a job',
      purpose: 'Submit a job',
      exposedBy: { kind: 'finding', id: 'queue' },
      entries: [submit],
      implementations: [queue, submit],
    };
    const group = {
      ...support,
      kind: 'behavior-group',
      id: 'init',
      name: 'Initialize attempts',
      region: {
        path: 'queue.ts',
        kind: 'region',
        enclosing: { range: queue.range, qualifiedSymbol: 'put' },
        range: { kind: 'columns', startLine: 1, startColumn: 23, endLine: 4, endColumn: 1 },
      },
      members: [{ ...lines('queue.ts', 2), kind: 'assignment' }],
    };
    const result = bind([
      capability,
      group,
      { ...capability, id: 'retry', name: 'Retry a job', entries: [retry] },
      responsibility,
    ]);
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    expect(snapshot.records.filter(({ kind }) => kind === 'Component')).toHaveLength(1);
    expect(snapshot.records.filter(({ kind }) => kind === 'Operation')).toHaveLength(2);
    expect(snapshot.records.filter(({ kind }) => kind === 'BehaviorGroup')).toHaveLength(1);
    expect(snapshot.associations.filter(({ kind }) => kind === 'ImplementedBy')).toHaveLength(4);
    expect(snapshot.associations.filter(({ kind }) => kind === 'ExposesOperation')).toHaveLength(2);
    expect(snapshot.records.filter(({ kind }) => kind === 'Callable')).toEqual(
      candidate.records.filter(({ kind }) => kind === 'Callable'),
    );
    const put = snapshot.records.find(
      (record) => record.kind === 'Callable' && record.callableName === 'put',
    );
    const fromAnotherCallable = snapshot.records.find(
      (record) => record.kind === 'Return' && record.ownerId !== put?.id,
    );
    if (fromAnotherCallable?.kind !== 'Return') throw new Error('Expected compiled return');
    const { snapshotId, ...body } = snapshot;
    const outsideGroup = {
      ...body,
      records: body.records.map((record) =>
        record.kind === 'BehaviorGroup'
          ? { ...record, memberIds: [fromAnotherCallable.id] }
          : record,
      ),
    };
    const changedId = CanonicalIdentity.snapshotId(outsideGroup);
    expect(changedId).not.toBe(snapshotId);
    expect(() => SirDraft.reconstruct({ ...outsideGroup, snapshotId: changedId })).toThrow(
      /outside its region/i,
    );
  });

  it('deduplicates equivalent identities and retains qualifying evidence across reordered findings', () => {
    const first = {
      ...support,
      kind: 'responsibility',
      id: 'first',
      name: 'Queue admission',
      purpose: 'Accept work',
      members: owners,
    };
    const second = {
      ...first,
      id: 'second',
      members: [...owners].reverse(),
      evidence: [lines('start.ts', 3)],
    };
    const one = bind([first, second]).draft.candidate();
    const two = bind([
      { ...second, id: 'renamed' },
      { ...first, id: 'also-renamed' },
    ]).draft.candidate();
    expect(one.snapshotId).toBe(two.snapshotId);
    const component = one.records.find(({ kind }) => kind === 'Component');
    expect(component?.evidenceIds).toHaveLength(2);
    expect(
      bind([{ ...first, name: 'Another display name' }])
        .draft.candidate()
        .records.find(({ kind }) => kind === 'Component')?.id,
    ).toBe(component?.id);
  });

  it('does not publish conflicting ownership or the capabilities that depend on it', () => {
    const first = {
      ...support,
      kind: 'responsibility',
      id: 'first',
      name: 'Queue admission',
      purpose: 'Accept work',
      members: owners.slice(0, 2),
    };
    const second = { ...first, id: 'second', members: [owners[0], owners[2]] };
    const capability = {
      ...support,
      kind: 'capability',
      id: 'submit',
      name: 'Start a job',
      purpose: 'Submit a job',
      exposedBy: { kind: 'finding', id: 'first' },
      entries: [submit],
      implementations: [queue],
    };
    const independent = {
      ...support,
      kind: 'system-purpose',
      id: 'system',
      name: 'Queue service',
      purpose: 'Store jobs',
    };
    const result = bind([capability, first, independent, second]);
    const snapshot = result.draft.candidate();
    expect(snapshot.records.some(({ kind }) => kind === 'System')).toBe(true);
    expect(snapshot.records.some(({ kind }) => kind === 'Component' || kind === 'Operation')).toBe(
      false,
    );
    expect(snapshot.coverage.find(({ analysis }) => analysis === 'semantics')).toMatchObject({
      status: 'partial',
    });
    expect(result.dispositions.filter(({ status }) => status === 'withheld')).toHaveLength(3);
  });

  it('withholds dangling references, invalid membership and contradictions independently', () => {
    const missing = {
      ...support,
      kind: 'capability',
      id: 'lost',
      name: 'Unknown',
      purpose: 'Unknown',
      exposedBy: { kind: 'finding', id: 'missing' },
      entries: [submit],
      implementations: [queue],
    };
    const invalid = {
      ...support,
      kind: 'responsibility',
      id: 'invalid',
      name: 'Return value',
      purpose: 'Wrong boundary',
      members: [{ role: 'owner', anchor: { ...lines('queue.ts', 3), kind: 'return' } }],
    };
    const interpretation = {
      ...support,
      kind: 'interpretation',
      id: 'type',
      subject: { kind: 'source', anchor: { ...lines('queue.ts', 2), kind: 'assignment' } },
      description: 'Initialize attempt counter',
    };
    const result = bind([missing, invalid, interpretation]);
    expect(
      result.draft.candidate().records.find(({ kind }) => kind === 'Assignment'),
    ).toMatchObject({ semanticDescription: 'Initialize attempt counter' });
    expect(result.dispositions.filter(({ status }) => status === 'withheld')).toHaveLength(2);
  });

  it('retains independently established capability claims and records unsupported claims as gaps', () => {
    const result = bind([
      {
        ...support,
        kind: 'capability',
        id: 'public-entry',
        name: 'Submit a job',
        purpose: 'Accept work through the public entry point',
        exposedBy: { kind: 'source', anchor: submit },
        entries: [submit, { ...retry, qualifiedSymbol: 'unestablished' }],
        implementations: [queue, { ...lines('start.ts', 3), kind: 'module' }],
      },
    ]);
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    const operation = snapshot.records.find(({ kind }) => kind === 'Operation');
    const entry = snapshot.records.find(
      (record) => record.kind === 'Callable' && record.callableName === 'submit',
    );
    const implementation = snapshot.records.find(
      (record) => record.kind === 'Callable' && record.callableName === 'put',
    );
    expect(operation).toBeDefined();
    expect(snapshot.associations).toContainEqual(
      expect.objectContaining({
        kind: 'ExposesOperation',
        sourceId: entry?.id,
        targetId: operation?.id,
      }),
    );
    expect(snapshot.associations.filter(({ kind }) => kind === 'ImplementedBy')).toEqual([
      expect.objectContaining({ sourceId: operation?.id, targetId: implementation?.id }),
    ]);
    expect(snapshot.records).toContainEqual(
      expect.objectContaining({ kind: 'AnalysisGap', reason: 'invalid-capability-implementation' }),
    );
  });

  it('retains a registered role claim alongside a compiler-established callable name', () => {
    const role = 'urn:uuid:2bfe3822-856c-5f84-966c-8e7e5b7948e2';
    const interpretation = {
      ...support,
      kind: 'interpretation',
      id: 'semantics',
      role,
      subject: { kind: 'source', anchor: queue },
      description: 'Store pending work',
    };
    const snapshot = new SirSnapshotSchema().payload(bind([interpretation]).draft.candidate());
    const put = snapshot.records.find(
      (record) => record.kind === 'Callable' && record.callableName === 'put',
    );
    expect(put).toMatchObject({ descriptiveName: 'put' });
    expect(snapshot.records.find(({ kind }) => kind === 'SemanticRoleClaim')).toMatchObject({
      roleIri: role,
      subjectId: put?.id,
      semanticDescription: 'Store pending work',
    });
  });

  it('rejects duplicate IDs and keeps a cyclic scope from admitting independent claims', () => {
    const responsibility = {
      ...support,
      kind: 'responsibility',
      id: 'one',
      name: 'Queue jobs',
      purpose: 'Accept work',
      members: owners,
    };
    expect(() => bind([responsibility, responsibility])).toThrow(/duplicate semantic finding/i);
    const result = bind([
      { ...responsibility, scope: { kind: 'finding', id: 'two' } },
      { ...responsibility, id: 'two', scope: { kind: 'finding', id: 'one' } },
      {
        ...support,
        kind: 'system-purpose',
        id: 'system',
        name: 'Queue service',
        purpose: 'Store jobs',
      },
    ]);
    expect(result.dispositions.filter(({ status }) => status !== 'bound')).toEqual([
      { id: 'one', status: 'withheld', reason: 'cyclic-finding-dependency' },
      { id: 'two', status: 'withheld', reason: 'cyclic-finding-dependency' },
    ]);
    expect(result.dispositions.find(({ id }) => id === 'system')?.status).toBe('bound');
  });
});
