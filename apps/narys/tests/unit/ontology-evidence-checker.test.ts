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

function span(path: string, text: string, excerpt: string): CheckedSpan {
  const offset = text.indexOf(excerpt);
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
  } = {},
) {
  const dispatch = [
    `import ${config.typeOnly ? 'type ' : ''}{ AnalysisWorker } from './worker';`,
    'class OtherWorker { runDueWork(input: number) { return input; } }',
    `export function dispatch() { const café = true; const worker = new ${config.otherReceiver ? 'OtherWorker' : 'AnalysisWorker'}(); return ${invocation}; }`,
  ].join('\n');
  const checker = new OntologyEvidenceChecker(
    new Map([
      [callerPath, dispatch],
      [workerPath, worker],
    ]),
  );
  return checker.binding(
    span(callerPath, dispatch, invocation),
    span(workerPath, worker, config.citedTarget ?? declaration),
    span(callerPath, dispatch, 'worker.runDueWork'),
    'worker.runDueWork',
  );
}

describe('checked TypeScript call bindings', () => {
  it('resolves a concrete cross-file value binding with nested calls and UTF-8 byte offsets', () => {
    expect(check()).toEqual({ caller: 'dispatch', callee: 'AnalysisWorker.runDueWork' });
  });

  it('rejects a type-only import, a different receiver and a nondeclaration span', () => {
    expect(check({ typeOnly: true })).toBeUndefined();
    expect(check({ otherReceiver: true })).toBeUndefined();
    expect(check({ citedTarget: 'return input;' })).toBeUndefined();
  });
});
