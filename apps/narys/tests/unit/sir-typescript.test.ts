import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '../../src/feature/semantic-model/domain/canonical-identity';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const file = new URL('../../../../docs/sir/executable/fixtures/bank-account.ts', import.meta.url);
const bytes = readFileSync(file);
const origin = {
  repository: 'synthetic:bank-account-example',
  revision: `sha256:${CanonicalIdentity.sha256(bytes)}`,
};

it('derives await failure, loop transfer, and qualified cleanup from the pinned bank-account source', () => {
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      files: [{ path: 'bank-account.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    })
    .candidate();
  const records = new Map<string, (typeof snapshot.records)[number]>(
    snapshot.records.map((record) => [record.id, record]),
  );
  const execute = snapshot.records.find(
    (record) => record.kind === 'Callable' && record.callableName === 'execute',
  );
  const edges = snapshot.records
    .filter((record) => record.kind === 'ControlFlowTransition')
    .filter((record) => record.ownerId === execute?.id);
  const callNamed = (name: string) =>
    snapshot.records.find((record) => {
      if (record.kind !== 'CallSite') return false;
      const written = records.get(record.targetReferenceId);
      return (
        written?.kind === 'WrittenCallTargetReference' && written.writtenReferenceText === name
      );
    });
  const save = callNamed('this.repository.save');
  const log = callNamed('this.logger.info');
  const saveAwait = edges.find(
    (edge) =>
      edge.sourceId === save?.id &&
      edge.transitionKind === 'normal' &&
      records.get(edge.targetId)?.kind === 'Await',
  )?.targetId;
  expect(saveAwait).toBeDefined();
  expect(
    edges.some((edge) => edge.sourceId === saveAwait && edge.transitionKind === 'exception'),
  ).toBe(true);
  expect(edges.some((edge) => edge.sourceId === log?.id)).toBe(true);
  expect(edges.filter((edge) => edge.transitionKind === 'iteration-next')).toHaveLength(1);
  expect(edges.filter((edge) => edge.transitionKind === 'iteration-exhausted')).toHaveLength(1);
  expect(edges.filter((edge) => edge.transitionKind === 'case')).toHaveLength(4);
  const resumes = edges.filter((edge) => edge.transitionKind === 'finally-resume');
  expect(resumes.map((edge) => edge.cleanup?.completionKind).sort()).toEqual([
    'continue',
    'return',
    'throw',
    'throw',
  ]);
  expect(new Set(resumes.map((edge) => edge.cleanup?.token)).size).toBe(4);
  const finalLog = snapshot.records.find((record) => {
    if (record.kind !== 'CallSite') return false;
    const span = records.get(record.evidenceIds[0] ?? '');
    return (
      span?.kind === 'SourceSpan' &&
      bytes.subarray(span.startByte, span.endByteExclusive).toString().includes('Completed attempt')
    );
  });
  expect(finalLog).toBeDefined();
  expect(
    edges.some((edge) => {
      const target = records.get(edge.targetId);
      return (
        edge.sourceId === finalLog?.id &&
        edge.transitionKind === 'exception' &&
        target?.kind === 'ControlPoint' &&
        target.pointKind === 'exception-exit'
      );
    }),
  ).toBe(true);
});

it('visits a conditional inside a template substitution before returning', () => {
  const draft = new TypeScriptSirAnalysis().extract({
    origin,
    startedAt: '2026-12-05T00:00:00Z',
    files: [
      {
        path: 'template.ts',
        bytes: Buffer.from(
          'export function label(flag: boolean) { return `value ${flag ? "yes" : "no"}` }',
        ),
      },
    ],
  });
  const records = draft.candidate().records;
  expect(records.some((record) => record.kind === 'Decision')).toBe(true);
  const flow = records.filter((record) => record.kind === 'ControlFlowTransition');
  expect(flow.some((record) => record.transitionKind === 'true')).toBe(true);
  expect(flow.some((record) => record.transitionKind === 'false')).toBe(true);
  expect(flow.some((record) => record.transitionKind === 'return')).toBe(true);
});

describe('deterministic TypeScript SIR declarations', () => {
  it('establishes declarations, typed inputs and source evidence from the real bank-account file', () => {
    const analysis = new TypeScriptSirAnalysis();
    const draft = analysis.extract({
      origin,
      files: [{ path: 'bank-account.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    });
    const snapshot = draft.candidate();
    expect(snapshot.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'ClassDeclaration',
          descriptiveName: 'BankAccountApplicationService',
        }),
        expect.objectContaining({
          kind: 'InterfaceDeclaration',
          descriptiveName: 'ProcessBankAccountCommand',
        }),
        expect.objectContaining({
          kind: 'TypeDeclaration',
          descriptiveName: 'BankAccountOperation',
        }),
        expect.objectContaining({ kind: 'Callable', callableName: 'execute' }),
        expect.objectContaining({
          kind: 'OperationInput',
          inputName: 'command',
        }),
        expect.objectContaining({ kind: 'Loop', loopKind: 'pre-test' }),
        expect.objectContaining({
          kind: 'CollectionIteration',
          iterationSource: 'command.operations',
        }),
        expect.objectContaining({
          kind: 'BranchRegion',
          branchKind: 'case',
          caseExpression: '"WITHDRAW"',
        }),
        expect.objectContaining({ kind: 'FinallyClause' }),
        expect.objectContaining({ kind: 'Continue' }),
        expect.objectContaining({ kind: 'Await' }),
        expect.objectContaining({
          kind: 'WrittenCallTargetReference',
          writtenReferenceText: 'this.repository.save',
        }),
      ]),
    );
    const command = snapshot.records.find(
      (record) => record.kind === 'OperationInput' && record.inputName === 'command',
    );
    if (command?.kind !== 'OperationInput') throw new Error('Missing declared command input');
    expect(command.declaredInputTypeId).toBeDefined();
    expect(
      snapshot.records.filter(
        (record) =>
          record.kind === 'WrittenCallTargetReference' &&
          record.writtenReferenceText === 'account.isFrozen',
      ),
    ).toHaveLength(2);
    expect(snapshot.records.some((record) => record.kind === 'EffectClaim')).toBe(false);
    expect(snapshot.coverage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ analysis: 'behavior', status: 'partial' }),
      ]),
    );
    expect(draft.verifyEvidence({ read: () => bytes }, origin, [])).toBeGreaterThan(0);
  });

  it('preserves declarations and Unicode source evidence after the former 400 KB cap', () => {
    const bytes = Buffer.from(`// ${'😀'.repeat(105_000)}\nexport function later(): void { }`);
    const draft = new TypeScriptSirAnalysis().extract({
      origin,
      files: [{ path: 'large.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    });
    const snapshot = draft.candidate();
    const callable = snapshot.records.find(
      (record) => record.kind === 'Callable' && record.callableName === 'later',
    );
    expect(callable).toBeDefined();
    const span = snapshot.records.find((record) => record.id === callable?.evidenceIds[0]);
    if (span?.kind !== 'SourceSpan') throw new Error('Missing declaration source span');
    expect(span.startByte).toBeGreaterThan(400_000);
    expect(draft.verifyEvidence({ read: () => bytes }, origin, [])).toBeGreaterThan(0);
  });

  it('establishes simple return flow without connecting an abrupt exit to the lexical successor', () => {
    const bytes = Buffer.from('export function done() { return 1; return 2; }');
    const snapshot = new TypeScriptSirAnalysis()
      .extract({ origin, files: [{ path: 'return.ts', bytes }], startedAt: '2026-12-05T00:00:00Z' })
      .candidate();
    const returns = snapshot.records.filter((record) => record.kind === 'Return');
    const transitions = snapshot.records.filter(
      (record) => record.kind === 'ControlFlowTransition',
    );
    expect(returns).toHaveLength(2);
    expect(transitions.map((record) => record.transitionKind)).toEqual(['normal', 'return']);
    expect(transitions.some((record) => record.targetId === returns[1]?.id)).toBe(false);
  });

  it('resolves imported interface methods as declarations without establishing runtime dispatch', () => {
    const files = [
      {
        path: 'src/port.ts',
        bytes: Buffer.from('export interface Store { save(n: number): void }'),
      },
      {
        path: 'src/worker.ts',
        bytes: Buffer.from(
          "import type { Store } from './port.js'; export function work(store: Store) { store.save(42); }",
        ),
      },
      { path: 'assets/icon.png', bytes: Uint8Array.of(0xff, 0x89, 0x00) },
    ];
    const snapshot = new TypeScriptSirAnalysis()
      .extract({ origin, files, startedAt: '2026-12-05T00:00:00Z' })
      .candidate();
    const invocation = snapshot.records.find((record) => record.kind === 'CallSite');
    const declaration = snapshot.records.find(
      (record) => record.kind === 'Callable' && record.callableName === 'save',
    );
    const type = snapshot.records.find(
      (record) => record.kind === 'InterfaceDeclaration' && record.descriptiveName === 'Store',
    );
    expect(declaration).toBeDefined();
    expect(type).toBeDefined();
    expect(invocation).toBeDefined();
    const bindings = snapshot.records.filter((record) => record.kind === 'TargetBinding');
    expect(bindings).toHaveLength(1);
    expect(bindings[0]).toMatchObject({
      bindingLevel: 'declared',
      callableId: declaration?.id,
      referenceId: invocation?.targetReferenceId,
    });
    expect(invocation?.applicableBindingIds).toEqual([bindings[0]?.id]);
    expect(
      snapshot.records.find(
        (record) => record.kind === 'OperationInput' && record.inputName === 'store',
      ),
    ).toMatchObject({
      declaredInputTypeId: type?.id,
    });
  });
});

it('builds exact guarded flow for nested decisions and a loop without sending abrupt exits to lexical successors', () => {
  const code = [
    'export function choose(run: boolean, stop: boolean, fail: boolean) {',
    '  while (run) {',
    '    if (stop) break;',
    '    if (fail) throw 1;',
    '    continue;',
    '    return 99;',
    '  }',
    '  return 42;',
    '}',
  ].join('\n');
  const bytes = Buffer.from(code);
  const draft = new TypeScriptSirAnalysis().extract({
    origin,
    files: [{ path: 'flow.ts', bytes }],
    startedAt: '2026-12-05T00:00:00Z',
  });
  const snapshot = draft.candidate();
  const records = new Map<string, (typeof snapshot.records)[number]>(
    snapshot.records.map((r) => [r.id, r]),
  );
  const lines = (id: string) => {
    const evidence = records.get(id)?.evidenceIds[0];
    const span = evidence === undefined ? undefined : records.get(evidence);
    return span?.kind === 'SourceSpan' ? span.startLine : undefined;
  };
  const flow = snapshot.records.filter((record) => record.kind === 'ControlFlowTransition');
  expect(snapshot.coverage).toEqual(
    expect.arrayContaining([expect.objectContaining({ analysis: 'behavior', status: 'complete' })]),
  );
  for (const [guardText, expected] of [
    ['run', 2],
    ['stop', 3],
    ['fail', 4],
  ] as const) {
    const routed = flow.filter(({ guardId }) => {
      const guard = guardId === undefined ? undefined : records.get(guardId);
      return guard?.kind === 'GuardCondition' && guard.guardExpression === guardText;
    });
    expect(routed.map(({ transitionKind }) => transitionKind).sort()).toEqual(['false', 'true']);
    expect(routed.map(({ sourceId }) => lines(sourceId))).toEqual([expected, expected]);
  }
  const leaving = flow.find(({ transitionKind }) => transitionKind === 'break');
  expect(lines(leaving?.targetId ?? '')).toBe(8);
  const repeat = flow.find(({ transitionKind }) => transitionKind === 'continue');
  expect(lines(repeat?.targetId ?? '')).toBe(2);
  expect(
    flow.filter(({ sourceId, targetId }) => lines(sourceId) === 7 || lines(targetId) === 7),
  ).toEqual([]);
  const abrupt = flow.find(({ transitionKind }) => transitionKind === 'throw');
  expect(records.get(abrupt?.targetId ?? '')).toMatchObject({
    kind: 'ControlPoint',
    pointKind: 'exception-exit',
  });
  expect(draft.verifyEvidence({ read: () => bytes }, origin, [])).toBeGreaterThan(0);
});

it('retains a partial coverage gap when a guard could run arbitrary user code', () => {
  const bytes = Buffer.from(
    'export function choose(flag: () => boolean) { if (flag()) return 1; return 2; }',
  );
  const result = new TypeScriptSirAnalysis()
    .extract({
      origin,
      files: [{ path: 'opaque.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    })
    .candidate();
  expect(result.coverage).toEqual(
    expect.arrayContaining([expect.objectContaining({ analysis: 'behavior', status: 'partial' })]),
  );
  expect(result.records.some((r) => r.kind === 'ControlFlowTransition')).toBe(false);
});

it('preserves guard operand order and distinct short-circuit paths', () => {
  const bytes = Buffer.from(
    'export function branch(a: boolean, b: boolean) { if (a && b) return 1; return 0; }',
  );
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      files: [{ path: 'short.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    })
    .candidate();
  const first = snapshot.records.find(
    (r) => r.kind === 'GuardCondition' && r.guardExpression === 'a',
  );
  const second = snapshot.records.find(
    (r) => r.kind === 'GuardCondition' && r.guardExpression === 'b',
  );
  const flow = snapshot.records.filter((r) => r.kind === 'ControlFlowTransition');
  const secondCheck = flow.find((r) => r.guardId === second?.id && r.guardId !== undefined);
  const continueFirst = flow.find((r) => r.transitionKind === 'true' && r.guardId === first?.id);
  const skipFirst = flow.find((r) => r.transitionKind === 'false' && r.guardId === first?.id);
  expect(secondCheck).toBeDefined();
  expect(continueFirst?.targetId).toBe(secondCheck?.sourceId);
  expect(skipFirst?.targetId).not.toBe(secondCheck?.sourceId);
  expect(
    flow.some(
      (r) =>
        r.transitionKind === 'false' &&
        r.guardId === second?.id &&
        r.targetId === skipFirst?.targetId,
    ),
  ).toBe(true);
});

it('preserves switch fallthrough with distinct case, unmatched, and break transfers', () => {
  const bytes = Buffer.from(
    'export function choose(value: number) { switch (value) { case 1: ; case 2: break; case 3: return 3; } return 0; }',
  );
  const snapshot = new TypeScriptSirAnalysis()
    .extract({
      origin,
      files: [{ path: 'switch.ts', bytes }],
      startedAt: '2026-12-05T00:00:00Z',
    })
    .candidate();
  const flow = snapshot.records.filter((r) => r.kind === 'ControlFlowTransition');
  const first = flow.find((r) => r.transitionKind === 'case' && r.caseExpression === '1');
  const second = flow.find((r) => r.transitionKind === 'case' && r.caseExpression === '2');
  const unmatched = flow.find((r) => r.transitionKind === 'case-unmatched');
  const stop = flow.find((r) => r.transitionKind === 'break');
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  expect(unmatched).toBeDefined();
  expect(stop?.targetId).toBe(unmatched?.targetId);
  expect(
    flow.some(
      (r) =>
        r.transitionKind === 'normal' &&
        r.sourceId === first?.targetId &&
        r.targetId === second?.targetId,
    ),
  ).toBe(true);
});

it('uses pinned compiler settings and the project root selection for declaration binding', () => {
  const sources = {
    'configs/base.json': JSON.stringify({
      compilerOptions: {
        baseUrl: '..',
        paths: { '@port': ['apps/worker/src/port.ts'] },
      },
    }),
    'apps/worker/tsconfig.json': JSON.stringify({
      extends: '../../configs/base.json',
      include: ['src/**/*.ts'],
      exclude: ['src/omit.ts'],
    }),
    'apps/worker/src/port.ts': 'export interface Port { publish(): void }',
    'apps/worker/src/main.ts':
      "import type { Port } from '@port'; export function run(port: Port) { port.publish(); }",
    'apps/worker/src/omit.ts': 'export function outsideConfiguredRoots() { return 1 }',
  };
  const draft = new TypeScriptSirAnalysis().extract({
    origin,
    startedAt: '2026-12-05T00:00:00Z',
    files: Object.entries(sources).map(([path, text]) => ({ path, bytes: Buffer.from(text) })),
  });
  const result = draft.candidate();
  const declaration = result.records.find(
    (r) => r.kind === 'Callable' && r.callableName === 'publish',
  );
  expect(declaration).toBeDefined();
  expect(result.records).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: 'TargetBinding',
        callableId: declaration?.id,
        bindingLevel: 'declared',
      }),
    ]),
  );
  expect(
    result.records.some(
      (r) => r.kind === 'Callable' && r.callableName === 'outsideConfiguredRoots',
    ),
  ).toBe(false);
  expect(result.coverage).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        subjectId: result.sourceRevisionId,
        analysis: 'structure',
        status: 'partial',
      }),
    ]),
  );
});

it('binds a declaration already established in another pinned compiler program', () => {
  const sources = {
    'packages/ports/tsconfig.json': JSON.stringify({ include: ['src/**/*.ts'] }),
    'packages/ports/src/port.ts': 'export interface Port { publish(): void }',
    'services/worker/tsconfig.json': JSON.stringify({
      compilerOptions: { paths: { '@port': ['../../packages/ports/src/port.ts'] } },
      include: ['src/**/*.ts'],
    }),
    'services/worker/src/main.ts':
      "import type { Port } from '@port'; export function run(port: Port) { port.publish(); }",
  };
  const result = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00Z',
      files: Object.entries(sources).map(([path, value]) => ({ path, bytes: Buffer.from(value) })),
    })
    .candidate();
  const method = result.records.find((r) => r.kind === 'Callable' && r.callableName === 'publish');
  const type = result.records.find((r) => r.kind === 'InterfaceDeclaration');
  expect(method).toBeDefined();
  expect(type).toBeDefined();
  expect(result.records).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: 'TargetBinding',
        callableId: method?.id,
        bindingLevel: 'declared',
      }),
      expect.objectContaining({ kind: 'OperationInput', declaredInputTypeId: type?.id }),
    ]),
  );
});

it('keeps return and propagation distinct through the same finally block', () => {
  const result = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00Z',
      files: [
        {
          path: 'cleanup.ts',
          bytes: Buffer.from(`
          export function execute(flag: boolean) {
            try { if (flag) return 1; throw 2; }
            finally { if (flag) {} }
          }
        `),
        },
      ],
    })
    .candidate();
  const flow = result.records.filter((record) => record.kind === 'ControlFlowTransition');
  const entries = flow.filter((record) => record.transitionKind === 'finally-enter');
  const resumes = flow.filter((record) => record.transitionKind === 'finally-resume');
  expect(entries.map((r) => r.cleanup?.completionKind).sort()).toEqual(['return', 'throw']);
  expect(new Set(entries.map((r) => r.targetId)).size).toBe(1);
  expect(resumes.map((r) => r.cleanup?.token).sort()).toEqual(
    entries.map((r) => r.cleanup?.token).sort(),
  );
  expect(new Set(resumes.map((r) => r.targetId)).size).toBe(2);
  expect(flow.some((r) => r.transitionKind === 'return' || r.transitionKind === 'throw')).toBe(
    false,
  );
  expect(result.coverage.some((r) => r.analysis === 'behavior' && r.status === 'complete')).toBe(
    true,
  );
});

it('routes a caught throw through cleanup before resuming the enclosing loop', () => {
  const result = new TypeScriptSirAnalysis()
    .extract({
      origin,
      startedAt: '2026-12-05T00:00:00Z',
      files: [
        {
          path: 'retry.ts',
          bytes: Buffer.from(`
          export function retry(flag: boolean) {
            while (flag) {
              try { throw 1; }
              catch { continue; }
              finally {}
            }
            return 0;
          }
        `),
        },
      ],
    })
    .candidate();
  const flow = result.records.filter((record) => record.kind === 'ControlFlowTransition');
  const caught = flow.find((record) => record.transitionKind === 'throw');
  const entry = flow.find((record) => record.transitionKind === 'finally-enter');
  const resume = flow.find((record) => record.transitionKind === 'finally-resume');
  const loopTest = result.records.find(
    (record) =>
      record.kind === 'ControlPoint' &&
      record.pointKind === 'test' &&
      result.records.some((region) => region.id === record.regionId && region.kind === 'Loop'),
  );
  expect(caught?.sourceId).toBe(result.records.find((r) => r.kind === 'Throw')?.id);
  expect(result.records.find((record) => record.id === caught?.targetId)?.kind).toBe(
    'ControlPoint',
  );
  expect(entry?.sourceId).toBe(result.records.find((r) => r.kind === 'Continue')?.id);
  expect(entry?.cleanup?.completionKind).toBe('continue');
  expect(resume?.cleanup).toEqual(entry?.cleanup);
  expect(resume?.targetId).toBe(loopTest?.id);
  expect(flow.filter((r) => r.transitionKind === 'finally-resume')).toHaveLength(1);
});
