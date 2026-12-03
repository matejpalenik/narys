import { describe, expect, it } from 'vitest';
import {
  OntologyEvidenceChecker,
  type CheckedSpan,
} from '../../src/feature/architecture/infrastructure/analysis/ontology-evidence-checker';

const callerPath = 'src/dispatch.ts';
const workerPath = 'src/worker.ts';
const worker = 'export class AnalysisWorker { runDueWork(input: number) { return input; } }';
const invocation = 'worker.runDueWork(Date.now())';
const declaration = 'runDueWork(input: number) { return input; }';

function span(path: string, text: string, excerpt: string, last = false): CheckedSpan {
  const offset = last ? text.lastIndexOf(excerpt) : text.indexOf(excerpt);
  if (offset < 0) throw new Error('Invalid span fixture.');
  return {
    path,
    workspaceId: 'fixture',
    revision: 'a'.repeat(40),
    url: 'https://github.com/example/fixture',
    startLine: 1,
    endLine: 1,
    excerpt,
    startByte: Buffer.byteLength(text.slice(0, offset)),
    endByte: Buffer.byteLength(text.slice(0, offset) + excerpt),
  };
}

function check(
  config: {
    readonly typeOnly?: boolean;
    readonly otherReceiver?: boolean;
    readonly citedTarget?: string;
    readonly citedInvocation?: string;
    readonly beforeInvocation?: string;
    readonly workerSource?: string;
  } = {},
) {
  const dispatch = [
    `import ${config.typeOnly ? 'type ' : ''}{ AnalysisWorker } from './worker';`,
    'class OtherWorker { runDueWork(input: number) { return input; } }',
    `export function dispatch() { const café = true; const worker = new ${config.otherReceiver ? 'OtherWorker' : 'AnalysisWorker'}(); ${config.beforeInvocation ?? ''} return ${invocation}; }`,
  ].join('\n');
  const implementation = config.workerSource ?? worker;
  const checker = new OntologyEvidenceChecker(
    new Map([
      [callerPath, dispatch],
      [workerPath, implementation],
    ]),
  );
  const call = span(callerPath, dispatch, invocation, true);
  const target = span(workerPath, implementation, 'runDueWork(input: number) {', true);
  return checker.binding(
    { ...call, endByte: call.startByte + Buffer.byteLength(config.citedInvocation ?? invocation) },
    {
      ...target,
      endByte: target.startByte + Buffer.byteLength(config.citedTarget ?? target.excerpt),
    },
    span(callerPath, dispatch, 'worker.runDueWork', true),
    'worker.runDueWork',
  );
}

describe('checked TypeScript call bindings', () => {
  it('pages distinct invocation sites from the same file', () => {
    const source = `import { store } from './worker';
export function dispatch() {
  store();
  return store();
}`;
    const checker = new OntologyEvidenceChecker(
      new Map([
        [callerPath, source],
        [workerPath, 'export function store() { return 1; }'],
      ]),
    );
    const results = checker.callCandidates([callerPath], { offset: 1, limit: 1 });
    expect(results).toHaveLength(1);
    expect(results[0]?.invocation.startByte).toBe(source.lastIndexOf('store()'));
  });

  it('resolves a concrete cross-file value binding with nested calls and UTF-8 byte offsets', () => {
    expect(check()).toMatchObject({ caller: 'dispatch', callee: 'AnalysisWorker.runDueWork' });
  });

  it('withholds a concrete binding when an instance or its prototype can be changed before the call', () => {
    expect(check({ beforeInvocation: 'worker.runDueWork = () => 2;' })).toBeUndefined();
    expect(
      check({ beforeInvocation: 'const alias = worker; alias.runDueWork = () => 2;' }),
    ).toBeUndefined();
    expect(
      check({ beforeInvocation: 'AnalysisWorker.prototype.runDueWork = () => 2;' }),
    ).toBeUndefined();
    expect(
      check({
        workerSource: `export class AnalysisWorker { constructor() { this.runDueWork = () => 2; } ${declaration} }`,
      }),
    ).toBeUndefined();
  });

  it('withholds a method when a computed class member can shadow it', () => {
    expect(
      check({
        workerSource: `const key: string = ['run', 'DueWork'].join(''); export class AnalysisWorker { ${declaration} [key]() { return 2; } }`,
      }),
    ).toBeUndefined();
  });

  it.each([
    {
      scope: 'module',
      wrap: (source: string) => source,
      configure: "import { worker } from './dispatch'; worker.runDueWork = () => 2;",
    },
    {
      scope: 'namespace',
      wrap: (source: string) => `export namespace Workers { ${source} }`,
      configure: "import { Workers } from './dispatch'; Workers.worker.runDueWork = () => 2;",
    },
  ])(
    'withholds a method on a $scope instance that another module can mutate',
    ({ wrap, configure }) => {
      const exported = wrap(`export const worker = new AnalysisWorker();
export function dispatch() { return ${invocation}; }`);
      const source = `import { AnalysisWorker } from './worker';\n${exported}`;
      const proof = new OntologyEvidenceChecker(
        new Map([
          [callerPath, source],
          [workerPath, worker],
          ['src/configure.ts', configure],
        ]),
      );
      expect(
        proof.binding(
          span(callerPath, source, invocation),
          span(workerPath, worker, declaration),
          span(callerPath, source, 'worker.runDueWork'),
          'worker.runDueWork',
        ),
      ).toBeUndefined();
    },
  );

  it('requires a declared Next.js dependency before identifying an App Router handler', () => {
    const path = 'src/app/api/sample/route.ts';
    const source = 'export function GET(){ return new Response(); }';
    const inspect = (manifest: string) => {
      const inputs = new Map([
        ['package.json', manifest],
        [path, source],
      ]);
      return new OntologyEvidenceChecker(inputs).hasHttpEntry('.', inputs);
    };
    expect(inspect('{"scripts":{"next":"echo fixture"}}')).toBe(false);
    expect(inspect('{"dependencies":{"next":"16.4.6"}}')).toBe(true);
  });

  it('withholds a binding when a runtime namespace exposes the receiver class', () => {
    const source = `import { AnalysisWorker } from './worker';
export function dispatch() { const worker = new AnalysisWorker(); return ${invocation}; }`;
    const proof = new OntologyEvidenceChecker(
      new Map([
        [callerPath, source],
        [workerPath, worker],
        [
          'src/configure.ts',
          "import * as jobs from './worker'; jobs['AnalysisWorker'].prototype.runDueWork = () => 2;",
        ],
      ]),
    );
    expect(
      proof.binding(
        span(callerPath, source, invocation),
        span(workerPath, worker, declaration),
        span(callerPath, source, 'worker.runDueWork'),
        'worker.runDueWork',
      ),
    ).toBeUndefined();
  });

  it('retains a method whose class calls a source-declared static helper', () => {
    const source =
      'export class AnalysisWorker { static read(value: number) { return value; } runDueWork(input: number) { return AnalysisWorker.read(input); } }';
    expect(check({ workerSource: source })).toMatchObject({
      caller: 'dispatch',
      callee: 'AnalysisWorker.runDueWork',
    });
  });

  it('withholds direct calls when the source reassigns the declared function', () => {
    const source =
      'function work() { return 1; } export function dispatch(){ work = () => 2; return work(); }';
    const checker = new OntologyEvidenceChecker(new Map([[callerPath, source]]));
    expect(
      checker.binding(
        span(callerPath, source, 'work()', true),
        span(callerPath, source, 'function work() {'),
        span(callerPath, source, 'work', true),
        'work',
      ),
    ).toBeUndefined();
  });

  it('requires decisive invocation and declaration header spans', () => {
    expect(check({ citedInvocation: 'w' })).toBeUndefined();
    expect(check({ citedTarget: 'r' })).toBeUndefined();
    expect(
      check({ citedInvocation: 'worker.runDueWork(', citedTarget: 'runDueWork(input: number) {' }),
    ).toMatchObject({
      caller: 'dispatch',
      callee: 'AnalysisWorker.runDueWork',
    });
  });

  it('rejects a type-only import, a different receiver and a nondeclaration span', () => {
    expect(check({ typeOnly: true })).toBeUndefined();
    expect(check({ otherReceiver: true })).toBeUndefined();
    expect(check({ citedTarget: 'run' })).toBeUndefined();
  });
});
