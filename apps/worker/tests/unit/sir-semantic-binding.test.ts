import type { FindingSourceAnchor } from '../../src/feature/semantic-model/contract/semantic-findings-contract';
import { describe, expect, it } from 'vitest';
import { SemanticBindingService } from '../../src/feature/semantic-model/application/semantic-binding';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirDraft } from '@narys/semantic-model/domain/sir-draft';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SemanticFindingsContract } from '../../src/feature/semantic-model/contract/semantic-findings-contract';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';

const origin = { repository: 'fixture:service', revision: 'fixed-source' };
const files = new Map([
  [
    'payments.ts',
    Buffer.from(
      [
        'export function read(): number {',
        '  return 1;',
        '}',
        '',
        'export function unrelated(): number {',
        '  return 2;',
        '}',
        '',
        'const flag = false;',
      ].join('\n'),
    ),
  ],
  [
    'queue.ts',
    Buffer.from('export function put() {\n  const attempts = 0;\n  return attempts;\n}\n'),
  ],
  [
    'other.ts',
    Buffer.from(
      [
        'import { put as store } from "./queue.js";',
        'export function put() { return 7; }',
        'export function ignore() { if (false) store(); }',
        'export function both() { return store() + put(); }',
        'export function outer() { return both(); }',
      ].join('\n'),
    ),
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

class SemanticBindingFixture {
  private constructor() {}

  public static lines(
    this: void,
    path: string,
    startLine: number,
    endLine = startLine,
  ): {
    readonly path: string;
    readonly range: Extract<FindingSourceAnchor['range'], { kind: 'lines' }>;
  } {
    return { path, range: { kind: 'lines' as const, startLine, endLine } };
  }

  public static bind(
    this: void,
    findings: readonly unknown[],
  ): ReturnType<SemanticBindingService['bind']> {
    const artifact = SemanticFindingsContract.decode(
      Buffer.from(
        JSON.stringify({
          ...attempt,
          version: 'narys-semantic-findings/v1',
          ontologySelection: [
            {
              module: 'software',
              applicability: 'applicable',
              evidence: [SemanticBindingFixture.lines('queue.ts', 1)],
            },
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
}

const queue = {
  ...SemanticBindingFixture.lines('queue.ts', 1, 4),
  kind: 'callable',
  qualifiedSymbol: 'put',
};
const submit = {
  ...SemanticBindingFixture.lines('start.ts', 2, 4),
  kind: 'callable',
  qualifiedSymbol: 'submit',
};
const retry = {
  ...SemanticBindingFixture.lines('start.ts', 5, 7),
  kind: 'callable',
  qualifiedSymbol: 'retry',
};
const owners = [queue, submit, retry].map((anchor) => ({ anchor, role: 'owner' }));
const support = {
  basis: 'source-supported',
  evidence: [SemanticBindingFixture.lines('queue.ts', 2)],
};
const source = { read: (_origin: typeof origin, path: string) => files.get(path) };
const invocation = {
  id: 'submit-queue',
  kind: 'qualified-relationship',
  basis: 'source-supported',
  evidence: [SemanticBindingFixture.lines('start.ts', 3)],
  relationship: {
    kind: 'invokes',
    source: { kind: 'source', anchor: submit },
    target: { kind: 'source', anchor: queue },
    callOrRegistration: SemanticBindingFixture.lines('start.ts', 3),
  },
};

describe('evidence for proposed architecture', () => {
  const proposal = {
    ...support,
    id: 'group',
    kind: 'responsibility',
    name: 'Batch processing',
    purpose: 'Accept work',
    members: [{ role: 'owner', anchor: queue }],
  };
  const capability = {
    ...support,
    id: 'accept',
    kind: 'capability',
    name: 'Accept a batch',
    purpose: 'Accept work',
    exposedBy: { kind: 'finding', id: proposal.id },
    entries: [queue],
    implementations: [queue],
  };

  it('keeps stated uncertainty attached to the inferred component', () => {
    const result = SemanticBindingFixture.bind([
      { ...proposal, uncertainty: 'The service owner is unclear.' },
    ]).draft.candidate();
    const component = result.records.find((record) => record.kind === RecordKinds.Component);
    expect(component).toBeDefined();
    expect(result.records).toContainEqual(
      expect.objectContaining({
        kind: RecordKinds.AnalysisGap,
        subjectId: component?.id,
        reason: 'Extraction reported uncertainty. The service owner is unclear.',
      }),
    );
  });

  it('withholds unrelated ownership and its dependent operation even when all locations exist', () => {
    const result = SemanticBindingFixture.bind([
      { ...proposal, evidence: [SemanticBindingFixture.lines('other.ts', 2)] },
      capability,
    ]);
    expect(result.dispositions).toEqual(
      expect.arrayContaining([
        { id: proposal.id, status: 'withheld', reason: 'responsibility-members-unconfirmed' },
        { id: capability.id, status: 'withheld', reason: 'local-reference-not-established' },
      ]),
    );
    expect(
      result.draft
        .candidate()
        .records.some(
          (record) =>
            record.kind === RecordKinds.Component || record.kind === RecordKinds.Operation,
        ),
    ).toBe(false);
  });

  it('keeps only evidenced members and scopes the limitation to their component', () => {
    const members = [
      ...proposal.members,
      { role: 'participant', anchor: submit },
      { role: 'participant', anchor: { ...queue, ...SemanticBindingFixture.lines('other.ts', 2) } },
      {
        role: 'owner',
        anchor: {
          ...SemanticBindingFixture.lines('other.ts', 3),
          kind: 'callable',
          qualifiedSymbol: 'ignore',
        },
      },
    ];
    const result = SemanticBindingFixture.bind([{ ...proposal, members }, capability]);
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    const group = snapshot.records.find((record) => record.kind === RecordKinds.Component);
    const expected = SemanticBindingFixture.bind([{ ...proposal, members: members.slice(0, 2) }]);
    expect(group?.id).toBe(
      expected.draft.candidate().records.find((record) => record.kind === RecordKinds.Component)
        ?.id,
    );
    const links = snapshot.associations.filter((a) => a.sourceId === group?.id);
    expect(links.map((a) => a.kind).sort()).toEqual([
      'ComponentParticipation',
      'ExposesOperation',
      'StructuralPart',
    ]);
    const participation = links.find((a) => a.kind === AssociationKinds.ComponentParticipation);
    const evidence = snapshot.provenance.associations.find(
      (a) => a.associationId === participation?.id,
    )?.supports;
    expect(evidence).toMatchObject([{ basis: 'inferred' }]);
    expect(
      snapshot.records.filter(
        (record) =>
          record.kind === RecordKinds.SourceSpan && evidence?.[0]?.evidenceIds.includes(record.id),
      ),
    ).toContainEqual(expect.objectContaining({ path: 'start.ts', startLine: 3, endLine: 3 }));
    expect(
      snapshot.records.filter(
        (record) =>
          record.kind === RecordKinds.AnalysisGap &&
          record.subjectId === group?.id &&
          record.reason === 'responsibility-member-unconfirmed',
      ),
    ).toHaveLength(2);
  });

  it.each([
    [6, 6],
    [4, 6],
  ])('does not count adjacent declarations on lines %i–%i as member support', (from, to) => {
    const result = SemanticBindingFixture.bind([
      {
        ...proposal,
        members: [{ role: 'participant', anchor: submit }],
        evidence: [SemanticBindingFixture.lines('start.ts', from, to)],
      },
    ]);
    expect(result.dispositions).toMatchObject([{ status: 'withheld' }]);
  });

  it('does not use a rejected citation as a call witness for a different member', () => {
    const result = SemanticBindingFixture.bind([
      {
        ...proposal,
        members: [
          { role: 'owner', anchor: submit },
          { role: 'participant', anchor: queue },
        ],
        evidence: [
          SemanticBindingFixture.lines('start.ts', 2),
          SemanticBindingFixture.lines('start.ts', 3, 5),
        ],
      },
    ]);
    expect(result.dispositions).toMatchObject([{ status: 'bound' }]);
    expect(
      result.findingEvidence
        .get(proposal.id)
        ?.limitations.map((item) => item.reason)
        .sort(),
    ).toEqual(['responsibility-citation-unrelated', 'responsibility-member-unconfirmed']);
    expect(
      result.draft
        .candidate()
        .associations.some((link) => link.kind === AssociationKinds.ComponentParticipation),
    ).toBe(false);
  });

  it('keeps the same direct witness when two targets qualify and never spreads membership transitively', () => {
    const member = (line: number, qualifiedSymbol: string) => ({
      role: 'participant',
      anchor: {
        ...SemanticBindingFixture.lines('other.ts', line),
        kind: 'callable',
        qualifiedSymbol,
      },
    });
    const members = [...proposal.members, member(2, 'put'), member(4, 'both'), member(5, 'outer')];
    const evidence = [...proposal.evidence, SemanticBindingFixture.lines('other.ts', 2)];
    const bind = (reverse: boolean) =>
      SemanticBindingFixture.bind([
        {
          ...proposal,
          evidence: reverse ? [...evidence].reverse() : evidence,
          members: reverse ? [...members].reverse() : members,
        },
      ]).draft.candidate();
    const result = bind(false);
    expect(result.snapshotId).toBe(bind(true).snapshotId);
    const participants = new Set(
      result.associations.flatMap((link) =>
        link.kind === AssociationKinds.ComponentParticipation ? [link.targetId] : [],
      ),
    );
    expect(
      result.records
        .flatMap((record) =>
          record.kind === RecordKinds.Callable && participants.has(record.id)
            ? [record.callableName]
            : [],
        )
        .sort(),
    ).toEqual(['both', 'put']);
  });

  it('retains the established operation and discloses each unconfirmed input and outcome', () => {
    const result = SemanticBindingFixture.bind([
      proposal,
      {
        ...capability,
        inputs: [
          SemanticBindingFixture.lines('missing.ts', 1),
          SemanticBindingFixture.lines('queue.ts', 1),
        ],
        outcomes: [
          SemanticBindingFixture.lines('queue.ts', 3),
          { ...SemanticBindingFixture.lines('queue.ts', 2), excerpt: 'wrong' },
        ],
      },
    ]);
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    const operation = snapshot.records.find((record) => record.kind === RecordKinds.Operation);
    expect(operation).toBeDefined();
    expect(
      snapshot.associations.filter((a) => a.sourceId === operation?.id).map((a) => a.kind),
    ).toEqual(['ImplementedBy']);
    const gaps = snapshot.records.flatMap((record) =>
      record.kind === RecordKinds.AnalysisGap && record.subjectId === operation?.id
        ? [record.reason]
        : [],
    );
    expect(gaps.sort()).toEqual([
      'capability-input-unconfirmed',
      'capability-input-unresolved',
      'capability-outcome-invalid',
      'capability-outcome-unconfirmed',
    ]);
    const review = result.findingEvidence.get(capability.id);
    expect(review?.limitations).toHaveLength(4);
    const unconfirmed = review?.limitations.find(
      (x) => x.reason === 'capability-outcome-unconfirmed',
    );
    expect(unconfirmed?.evidenceIds).toHaveLength(1);
    expect(operation?.evidenceIds).not.toContain(unconfirmed?.evidenceIds[0]);
  });
});

describe('canonical knowledge contributed by source findings', () => {
  it('withholds the fabricated credit card encryption capability cited to an unrelated flag', () => {
    const read = {
      ...SemanticBindingFixture.lines('payments.ts', 1, 3),
      kind: 'callable',
      qualifiedSymbol: 'read',
    };
    const result = SemanticBindingFixture.bind([
      {
        id: 'encrypt-credit-cards',
        kind: 'capability',
        basis: 'source-supported',
        name: 'Encrypt credit card numbers',
        purpose: 'The software encrypts credit card numbers.',
        exposedBy: { kind: 'source', anchor: read },
        entries: [read],
        implementations: [
          {
            ...SemanticBindingFixture.lines('payments.ts', 5, 7),
            kind: 'callable',
            qualifiedSymbol: 'unrelated',
          },
        ],
        evidence: [SemanticBindingFixture.lines('payments.ts', 9)],
      },
    ]);
    const snapshot = result.draft.candidate();
    expect({
      dispositions: result.dispositions,
      operations: snapshot.records.flatMap((record) =>
        record.kind === RecordKinds.Operation ? [record.descriptiveName] : [],
      ),
      implementations: snapshot.associations.filter(
        ({ kind }) => kind === AssociationKinds.ImplementedBy,
      ),
    }).toEqual({
      dispositions: [expect.objectContaining({ id: 'encrypt-credit-cards', status: 'withheld' })],
      operations: [],
      implementations: [],
    });
  });

  it('records each workflow progression from its own source check', () => {
    const advances = (line: number) => ({
      from: 'submit',
      to: 'queue',
      basis: 'source-supported',
      evidence: [SemanticBindingFixture.lines('start.ts', line)],
      progression: {
        kind: 'invocation',
        witness: {
          path: 'start.ts',
          kind: 'invocation',
          range: {
            kind: 'columns',
            startLine: line,
            startColumn: 10,
            endLine: line,
            endColumn: 14,
          },
        },
      },
    });
    const id = 'submit-workflow';
    const result = SemanticBindingFixture.bind([
      {
        ...support,
        evidence: [SemanticBindingFixture.lines('start.ts', 3)],
        id,
        kind: 'workflow',
        name: 'Submit work to the queue',
        objective: 'Write the submitted work.',
        entries: ['submit'],
        steps: [
          {
            id: 'submit',
            name: 'Submit work',
            participant: { kind: 'source', anchor: submit },
            occurrence: SemanticBindingFixture.lines('start.ts', 3),
          },
          {
            id: 'queue',
            name: 'Write work',
            participant: { kind: 'source', anchor: queue },
            occurrence: SemanticBindingFixture.lines('queue.ts', 2),
          },
          {
            id: 'unverified',
            name: 'Unverified step',
            participant: {
              kind: 'source',
              anchor: {
                ...SemanticBindingFixture.lines('worker.ts', 3),
                kind: 'callable',
                qualifiedSymbol: 'Worker.debug',
              },
            },
            occurrence: SemanticBindingFixture.lines('start.ts', 5),
          },
        ],
        transitions: [advances(3), advances(6)],
      },
    ]);
    const snapshot = result.draft.candidate();
    const [bound] = snapshot.records.filter(({ kind }) => kind === RecordKinds.WorkflowTransition);
    expect(bound).toBeDefined();
    expect(result.dispositions[0]).toMatchObject({ id, status: 'bound' });
    expect(result.transitionDispositions).toMatchObject([
      { findingId: id, index: 0, status: 'bound', recordIds: [bound?.id] },
      {
        findingId: id,
        index: 1,
        status: 'withheld',
        reason: 'workflow-invocation-binding-not-established',
      },
    ]);
    const denied = result.transitionDispositions[1];
    const [span] = denied?.status === 'withheld' ? denied.evidenceIds : [];
    expect(snapshot.records.find(({ id }) => id === span)).toMatchObject({
      kind: 'SourceSpan',
      path: 'start.ts',
      startLine: 6,
    });
    const evidence = result.findingEvidence.get(id);
    const pathOf = (span: string) => {
      const record = snapshot.records.find(({ id }) => id === span);
      return record?.kind === RecordKinds.SourceSpan ? record.path : undefined;
    };
    expect(new Set(evidence?.evidenceIds.map(pathOf))).toEqual(new Set(['start.ts', 'queue.ts']));
    expect(
      new Set(evidence?.limitations.flatMap(({ evidenceIds }) => evidenceIds.map(pathOf))),
    ).toEqual(new Set(['start.ts', 'worker.ts']));
  });

  it('corroborates the existing invocation facts and preserves the compiler records', () => {
    const result = SemanticBindingFixture.bind([invocation]);
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    const submitCallable = candidate.records.find(
      (record) => record.kind === RecordKinds.Callable && record.callableName === 'submit',
    );
    const call = candidate.records.find(
      (record) => record.kind === RecordKinds.CallSite && record.callerId === submitCallable?.id,
    );
    if (call?.kind !== RecordKinds.CallSite) throw new Error('Expected the compiled invocation');
    const target = candidate.records.find(
      (record) =>
        record.kind === RecordKinds.TargetBinding && call.applicableBindingIds.includes(record.id),
    );
    if (target?.kind !== RecordKinds.TargetBinding) throw new Error('Expected the compiled target');
    expect(result.dispositions).toEqual([
      { id: invocation.id, status: 'bound', recordId: target.id },
    ]);
    const callee = candidate.records.find(({ id }) => id === target.callableId);
    expect(callee).toMatchObject({ kind: 'Callable', callableName: 'put' });
    expect(result.findingEvidence.get(invocation.id)?.evidenceIds).toContain(
      callee?.evidenceIds[0],
    );
    const computational = ({ kind }: { kind: string }) =>
      kind === RecordKinds.CallSite || kind === RecordKinds.TargetBinding;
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
    expect(
      SemanticBindingFixture.bind([{ ...invocation, id: 'reported-again' }]).draft.candidate()
        .snapshotId,
    ).toBe(snapshot.snapshotId);
  });

  it('connects capability references through their exact compiled implementations', () => {
    const capability = (id: string, method: typeof submit) => ({
      ...support,
      evidence: [SemanticBindingFixture.lines(method.path, method.range.startLine + 1)],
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
    const result = SemanticBindingFixture.bind([
      proposal,
      capability('submit', submit),
      capability('queue', queue),
    ]);
    expect(result.dispositions.every(({ status }) => status === 'bound')).toBe(true);
    const target = result.dispositions.find(({ id }) => id === proposal.id);
    expect(target).toEqual(SemanticBindingFixture.bind([invocation]).dispositions[0]);
    const mismatched = SemanticBindingFixture.bind([
      proposal,
      capability('submit', retry),
      capability('queue', queue),
    ]);
    expect(mismatched.dispositions.find(({ id }) => id === proposal.id)).toMatchObject({
      status: 'withheld',
      reason: 'invocation-caller-not-established',
    });
    expect(mismatched.dispositions.find(({ id }) => id === 'submit')?.status).toBe('bound');
  });

  it.each([
    [
      'a citation from another caller',
      { callOrRegistration: SemanticBindingFixture.lines('start.ts', 6) },
    ],
    ['a different callable target', { target: { kind: 'source', anchor: retry } }],
    [
      'two calls on the cited line',
      {
        source: {
          kind: 'source',
          anchor: {
            ...SemanticBindingFixture.lines('start.ts', 8),
            kind: 'callable',
            qualifiedSymbol: 'twice',
          },
        },
        callOrRegistration: SemanticBindingFixture.lines('start.ts', 8),
      },
    ],
  ])('withholds qualified invocations with %s', (_description, change) => {
    const result = SemanticBindingFixture.bind([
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
    const launch = {
      ...SemanticBindingFixture.lines('worker.ts', 5),
      kind: 'callable',
      qualifiedSymbol: 'launch',
    };
    const finding = {
      basis: 'source-supported',
      kind: 'capability',
      id: 'launch',
      name: 'Run work',
      purpose: 'Invoke the work handler.',
      exposedBy: { kind: 'source', anchor: launch },
      entries: [launch],
      implementations: [
        {
          ...SemanticBindingFixture.lines('worker.ts', 1, 4),
          kind: 'class',
          qualifiedSymbol: 'Worker',
        },
      ],
      evidence: [SemanticBindingFixture.lines('worker.ts', 2)],
    };
    const snapshot = new SirSnapshotSchema().payload(
      SemanticBindingFixture.bind([finding]).draft.candidate(),
    );
    const implementation = snapshot.associations.find(
      ({ kind }) => kind === AssociationKinds.ImplementedBy,
    );
    expect(snapshot.records.find(({ id }) => id === implementation?.targetId)).toMatchObject({
      kind: 'Callable',
      callableName: 'run',
    });
    expect(
      SemanticBindingFixture.bind([
        { ...finding, evidence: [SemanticBindingFixture.lines('worker.ts', 3)] },
      ]).dispositions,
    ).toMatchObject([{ status: 'withheld' }]);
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
      evidence: [...support.evidence, SemanticBindingFixture.lines('start.ts', 3)],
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
      members: [{ ...SemanticBindingFixture.lines('queue.ts', 2), kind: 'assignment' }],
    };
    const result = SemanticBindingFixture.bind([
      capability,
      group,
      {
        ...capability,
        id: 'retry',
        name: 'Retry a job',
        entries: [retry],
        implementations: [queue, retry],
        evidence: [...support.evidence, SemanticBindingFixture.lines('start.ts', 6)],
      },
      responsibility,
    ]);
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    expect(snapshot.records.filter(({ kind }) => kind === RecordKinds.Component)).toHaveLength(1);
    expect(snapshot.records.filter(({ kind }) => kind === RecordKinds.Operation)).toHaveLength(2);
    expect(snapshot.records.filter(({ kind }) => kind === RecordKinds.BehaviorGroup)).toHaveLength(
      1,
    );
    expect(
      snapshot.associations.filter(({ kind }) => kind === AssociationKinds.ImplementedBy),
    ).toHaveLength(4);
    expect(
      snapshot.associations.filter(({ kind }) => kind === AssociationKinds.ExposesOperation),
    ).toHaveLength(2);
    expect(snapshot.records.filter(({ kind }) => kind === RecordKinds.Callable)).toEqual(
      candidate.records.filter(({ kind }) => kind === 'Callable'),
    );
    const put = snapshot.records.find(
      (record) => record.kind === RecordKinds.Callable && record.callableName === 'put',
    );
    const fromAnotherCallable = snapshot.records.find(
      (record) => record.kind === RecordKinds.Return && record.ownerId !== put?.id,
    );
    if (fromAnotherCallable?.kind !== RecordKinds.Return)
      throw new Error('Expected compiled return');
    const { snapshotId, ...body } = snapshot;
    const outsideGroup = {
      ...body,
      records: body.records.map((record) =>
        record.kind === RecordKinds.BehaviorGroup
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

  it('does not use a shared implementation to connect two entry points that do not call each other', () => {
    const finding = {
      ...support,
      id: 'retry-job',
      kind: 'capability',
      name: 'Retry a job',
      purpose: 'Try accepting a job again',
      exposedBy: { kind: 'source', anchor: retry },
      entries: [retry],
      implementations: [queue, submit],
      evidence: [
        ...support.evidence,
        SemanticBindingFixture.lines('start.ts', 3),
        SemanticBindingFixture.lines('start.ts', 6),
      ],
    };
    const result = SemanticBindingFixture.bind([finding]);
    const snapshot = result.draft.candidate();
    const implementation = snapshot.associations.filter(
      ({ kind }) => kind === AssociationKinds.ImplementedBy,
    );
    const record = result.dispositions[0];
    expect(record?.status).toBe('bound');
    expect(implementation).toHaveLength(1);
    expect(snapshot.records.find(({ id }) => id === implementation[0]?.targetId)).toMatchObject({
      kind: RecordKinds.Callable,
      callableName: 'put',
    });
    expect(result.findingEvidence.get(finding.id)?.limitations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'capability-connection-unconfirmed' }),
        expect.objectContaining({ reason: 'capability-citation-unrelated' }),
      ]),
    );
    const [withoutUnsupported] = SemanticBindingFixture.bind([
      { ...finding, implementations: [queue] },
    ]).dispositions;
    expect(record).toEqual(withoutUnsupported);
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
      evidence: [SemanticBindingFixture.lines('start.ts', 3)],
    };
    const one = SemanticBindingFixture.bind([first, second]).draft.candidate();
    const two = SemanticBindingFixture.bind([
      { ...second, id: 'renamed' },
      { ...first, id: 'also-renamed' },
    ]).draft.candidate();
    expect(one.snapshotId).toBe(two.snapshotId);
    const component = one.records.find(({ kind }) => kind === RecordKinds.Component);
    expect(component?.evidenceIds).toHaveLength(2);
    expect(
      SemanticBindingFixture.bind([{ ...first, name: 'Another display name' }])
        .draft.candidate()
        .records.find(({ kind }) => kind === RecordKinds.Component)?.id,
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
    const result = SemanticBindingFixture.bind([capability, first, independent, second]);
    const snapshot = result.draft.candidate();
    expect(snapshot.records.some(({ kind }) => kind === RecordKinds.System)).toBe(true);
    expect(
      snapshot.records.some(
        ({ kind }) => kind === RecordKinds.Component || kind === RecordKinds.Operation,
      ),
    ).toBe(false);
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
      members: [
        {
          role: 'owner',
          anchor: { ...SemanticBindingFixture.lines('queue.ts', 3), kind: 'return' },
        },
      ],
    };
    const interpretation = {
      ...support,
      kind: 'interpretation',
      id: 'type',
      subject: {
        kind: 'source',
        anchor: { ...SemanticBindingFixture.lines('queue.ts', 2), kind: 'assignment' },
      },
      description: 'Initialize attempt counter',
    };
    const result = SemanticBindingFixture.bind([missing, invalid, interpretation]);
    expect(
      result.draft.candidate().records.find(({ kind }) => kind === RecordKinds.Assignment),
    ).toMatchObject({ semanticDescription: 'Initialize attempt counter' });
    expect(result.dispositions.filter(({ status }) => status === 'withheld')).toHaveLength(2);
  });

  it('retains independently established capability claims and records unsupported claims as gaps', () => {
    const result = SemanticBindingFixture.bind([
      {
        ...support,
        kind: 'capability',
        id: 'public-entry',
        name: 'Submit a job',
        purpose: 'Accept work through the public entry point',
        exposedBy: { kind: 'source', anchor: submit },
        entries: [submit, { ...retry, qualifiedSymbol: 'unestablished' }],
        implementations: [
          queue,
          { ...SemanticBindingFixture.lines('start.ts', 3), kind: 'module' },
        ],
      },
    ]);
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    const operation = snapshot.records.find(({ kind }) => kind === RecordKinds.Operation);
    const entry = snapshot.records.find(
      (record) => record.kind === RecordKinds.Callable && record.callableName === 'submit',
    );
    const implementation = snapshot.records.find(
      (record) => record.kind === RecordKinds.Callable && record.callableName === 'put',
    );
    expect(operation).toBeDefined();
    expect(snapshot.associations).toContainEqual(
      expect.objectContaining({
        kind: 'ExposesOperation',
        sourceId: entry?.id,
        targetId: operation?.id,
      }),
    );
    expect(
      snapshot.associations.filter(({ kind }) => kind === AssociationKinds.ImplementedBy),
    ).toEqual([expect.objectContaining({ sourceId: operation?.id, targetId: implementation?.id })]);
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
    const snapshot = new SirSnapshotSchema().payload(
      SemanticBindingFixture.bind([interpretation]).draft.candidate(),
    );
    const put = snapshot.records.find(
      (record) => record.kind === RecordKinds.Callable && record.callableName === 'put',
    );
    expect(put).toMatchObject({ descriptiveName: 'put' });
    expect(
      snapshot.records.find(({ kind }) => kind === RecordKinds.SemanticRoleClaim),
    ).toMatchObject({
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
    expect(() => SemanticBindingFixture.bind([responsibility, responsibility])).toThrow(
      /duplicate semantic finding/i,
    );
    const result = SemanticBindingFixture.bind([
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
