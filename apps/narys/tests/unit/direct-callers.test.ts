import { describe, expect, it } from 'vitest';
import { DirectCallers } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const snapshot = new TypeScriptSirAnalysis()
  .extract({
    origin: { repository: 'sample/scheduling', revision: '7'.repeat(40) },
    startedAt: '2026-12-05T00:00:00Z',
    files: [
      {
        path: 'gate.ts',
        bytes: Buffer.from('export function permits(value: number) { return value > 0; }'),
      },
      {
        path: 'worker.ts',
        bytes: Buffer.from(`
      import {permits as allowed} from './gate';
      export function poll(n: number) { if (n) allowed(n); else allowed(0); }
      export function enqueue(n: number) { return allowed(n); }
      export function indirect(fn: (n:number)=>boolean) { return fn(1); }
      export function repeat(n: number): number { return n ? repeat(n-1) : 0; }
    `),
      },
      {
        path: 'decoy.ts',
        bytes: Buffer.from(
          'function permits() { return false; } export function audit() {return permits();}',
        ),
      },
    ],
  })
  .candidate();
const functions = snapshot.records.filter((r) => r.kind === 'Callable');
const target = functions.find(
  (r) =>
    r.callableName === 'permits' &&
    snapshot.records.some(
      (q) => q.id === r.evidenceIds[0] && q.kind === 'SourceSpan' && q.path === 'gate.ts',
    ),
);
if (!target) throw Error('Missing fixture target.');
const request = {
  snapshotId: snapshot.snapshotId,
  targetId: target.id,
  context: { kind: 'contextless' },
} as const;

function read(input = request, rows = 5000, signal?: AbortSignal) {
  const limits = new StructureReadBudget(
    { statements: 150, items: 16000, bytes: 6000000, timeoutMs: 5000, rows },
    signal,
  );
  return DirectCallers.read(new InMemoryStructureFacts(snapshot, limits), input, limits);
}

describe('direct callers', () => {
  it('does not silently cap the reverse read at a forward preview size', async () => {
    const source = Array.from(
      { length: 24 },
      (_, i) => 'export function task' + i + '(){ return route(); }',
    ).join('\n');
    const many = new TypeScriptSirAnalysis()
      .extract({
        origin: { repository: 'sample/fanout', revision: '8'.repeat(40) },
        startedAt: '2026-12-05T00:00:00Z',
        files: [{ path: 'queue.ts', bytes: Buffer.from('function route(){return 1;}\n' + source) }],
      })
      .candidate();
    const callee = many.records.find((r) => r.kind === 'Callable' && r.callableName === 'route');
    if (!callee) throw Error('Missing target.');
    const query = { ...request, snapshotId: many.snapshotId, targetId: callee.id };
    const limits = new StructureReadBudget({
      statements: 150,
      items: 16000,
      bytes: 6000000,
      timeoutMs: 5000,
      rows: 5000,
    });
    const result = await DirectCallers.read(
      new InMemoryStructureFacts(many, limits),
      query,
      limits,
    );
    if (result.kind !== 'ready') throw Error(result.reason);
    expect(result.value).toEqual(DirectCallers.project(many, query));
    expect(result.value.callers.map((c) => c.name).sort()).toEqual(
      Array.from({ length: 24 }, (_, i) => 'task' + i).sort(),
    );
  });
  it('separates a possible implementation in a selected context from a declaration', async () => {
    const context = { kind: 'application-resolution', id: 'warehouse', evidenceIds: [] } as const;
    const input = {
      ...snapshot,
      contexts: [context],
      records: snapshot.records.map((row) =>
        row.kind === 'TargetBinding' && row.callableId === request.targetId
          ? { ...row, contextId: context.id, bindingLevel: 'implementation' as const }
          : row,
      ),
    };
    const global = DirectCallers.project(input, request);
    expect(global.callers).toEqual([]);
    const query = { ...request, context: { kind: 'selected' as const, ids: [context.id] } };
    const limits = new StructureReadBudget({
      statements: 150,
      items: 16000,
      bytes: 6000000,
      timeoutMs: 5000,
      rows: 5000,
    });
    const result = await DirectCallers.read(
      new InMemoryStructureFacts(input, limits),
      query,
      limits,
    );
    if (result.kind !== 'ready') throw Error(result.reason);
    expect(result.value).toEqual(DirectCallers.project(input, query));
    expect(result.value.scopeId).not.toEqual(global.scopeId);
    const calls = result.value.callers.flatMap((c) => c.sites);
    expect(calls).toHaveLength(3);
    for (const site of calls)
      expect(site.contributions).toMatchObject([
        {
          modality: 'possible-implementation',
          contextIds: [context.id],
          witness: { level: 'implementation' },
        },
      ]);
  });
  it('finds aliases by binding identity and retains distinct qualified sites on one caller', async () => {
    const result = await read();
    if (result.kind !== 'ready') throw Error(result.reason);
    const projected = result.value;
    expect(projected).toEqual(DirectCallers.project(snapshot, request));
    expect(projected.callers.map((c) => c.name).sort()).toEqual(['enqueue', 'poll']);
    const calls = projected.callers.flatMap((c) => c.sites);
    expect(new Set(calls.map((c) => c.id)).size).toBe(3);
    const poll = projected.callers.find((c) => c.name === 'poll');
    expect(poll?.sites).toHaveLength(2);
    expect(poll?.sites[0]?.contributions[0]?.qualifierIds).not.toEqual(
      poll?.sites[1]?.contributions[0]?.qualifierIds,
    );
    for (const site of calls) {
      expect(site.contributions).toMatchObject([
        {
          modality: 'declared-target',
          targetId: request.targetId,
          sourceId: site.id,
          witness: {
            kind: 'binding',
            callSiteId: site.id,
            level: 'declared',
          },
        },
      ]);
    }
    const reversed = { ...snapshot, records: snapshot.records.toReversed() };
    expect(DirectCallers.project(reversed, request)).toEqual(projected);
  });
  it('keeps recursion finite and returns an explicit empty known set for an uncalled function', async () => {
    for (const name of ['repeat', 'indirect']) {
      const fn = functions.find((r) => r.callableName === name);
      if (!fn) throw Error(name);
      const result = await read({ ...request, targetId: fn.id });
      if (result.kind !== 'ready') throw Error(result.reason);
      expect(result.value.callers.map((c) => c.id)).toEqual(name === 'repeat' ? [fn.id] : []);
    }
  });
  it('rejects stale targets, unavailable contexts, cancellation and insufficient work instead of reporting zero', async () => {
    expect(
      await read({
        ...request,
        snapshotId: ('urn:narys:sir:snapshot:' + 'a'.repeat(64)) as typeof snapshot.snapshotId,
      }),
    ).toEqual({ kind: 'failed', reason: 'unavailable' });
    expect(await read(request, 0)).toEqual({ kind: 'failed', reason: 'reader-limit' });
    expect(await read(request, 5000, AbortSignal.abort())).toEqual({
      kind: 'failed',
      reason: 'cancelled',
    });
    const limits = new StructureReadBudget({
      statements: 100,
      items: 9000,
      bytes: 3000000,
      timeoutMs: 5000,
      rows: 1000,
    });
    const reader = new InMemoryStructureFacts(snapshot, limits);
    expect(
      await DirectCallers.read(
        reader,
        { ...request, context: { kind: 'selected', ids: ['missing'] } },
        limits,
      ),
    ).toEqual({ kind: 'failed', reason: 'unknown-context' });
    expect(
      await DirectCallers.read(reader, { ...request, targetId: snapshot.sourceRevisionId }, limits),
    ).toEqual({ kind: 'failed', reason: 'invalid-selection' });
  });
  it('withholds calls when the target binding has no applicable support', () => {
    const bad = new Set(
      snapshot.records.flatMap((r) =>
        r.kind === 'TargetBinding' && r.callableId === request.targetId ? [String(r.id)] : [],
      ),
    );
    const input = {
      ...snapshot,
      provenance: {
        ...snapshot.provenance,
        facts: snapshot.provenance.facts.filter((f) => !bad.has(f.subjectId)),
      },
    };
    expect(DirectCallers.project(input, request).callers).toEqual([]);
  });
});
