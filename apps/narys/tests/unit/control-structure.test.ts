import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ControlStructure } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const repo = new TypeScriptSirAnalysis()
  .extract({
    origin: { repository: 'example/transit', revision: 'a'.repeat(40) },
    startedAt: '2026-12-05T00:00:00Z',
    files: [
      {
        path: 'fare.ts',
        bytes: Buffer.from(`
      export function quote(trips:string[]){
        for (const zone of trips) {
          if (!zone) continue;
          switch(zone){ case 'A': case 'B': return 2; default: return 5; }
        }
        if (!trips.length) return 0;
      }
      export function receipt(zones:string[]) {
        if (!zones) return;
        return quote(zones);
      }`),
      },
      { path: 'other.ts', bytes: Buffer.from('export function quote(n:number){return n;}') },
    ],
  })
  .candidate();
const board = new SirSnapshotSchema().decode(
  readFileSync(
    new URL('../../../storybook/fixtures/taskboard/taskboard.draft4.sir.json', import.meta.url),
    'utf8',
  ),
);
function query(name: string, snapshot = repo) {
  const owner = snapshot.records.find(
    (r) =>
      r.kind === 'Callable' &&
      r.callableName === name &&
      (name !== 'quote' || r.identity.key.includes('fare.ts')),
  );
  if (!owner) throw Error(name);
  return {
    targetId: owner.id,
    snapshotId: snapshot.snapshotId,
    context: { kind: 'contextless' },
  } as const;
}
async function project(name: string, snapshot = repo, rows = 16000) {
  const budget = new StructureReadBudget({
    statements: 350,
    items: 60000,
    bytes: 10000000,
    timeoutMs: 5000,
    rows,
  });
  return ControlStructure.read(
    new InMemoryStructureFacts(snapshot, budget),
    query(name, snapshot),
    budget,
  );
}
describe('scoped control structure', () => {
  it.each(['a && b', 'a || b'])(
    'retains the lexical guard for calls inside %s',
    async (condition) => {
      const snapshot = new TypeScriptSirAnalysis()
        .extract({
          origin: { repository: 'example/signals', revision: 'b'.repeat(40) },
          startedAt: '2026-12-05T00:00:00Z',
          files: [
            {
              path: 'signals.ts',
              bytes: Buffer.from(`
        import { DatabaseSync } from 'node:sqlite';
        const log = new DatabaseSync(':memory:');
        log.exec('CREATE TABLE pulses (id INTEGER PRIMARY KEY)');
        function pulse(){log.exec('INSERT INTO pulses VALUES (1)');}
        export function test(a:boolean,b:boolean){if(${condition}) pulse();}
      `),
            },
          ],
        })
        .candidate();
      const summary = ControlStructure.project(snapshot, query('test', snapshot));
      expect(summary.calls).toHaveLength(1);
      expect(await project('test', snapshot)).toEqual({ kind: 'ready', value: summary });
    },
  );
  it('counts each lexical construct once, preserving case, loop, and call boundaries', async () => {
    const summary = ControlStructure.project(repo, query('quote'));
    expect(await project('quote')).toEqual({ kind: 'ready', value: summary });
    expect(summary.counts).toEqual({ decisions: 2, loops: 1, switches: 1 });
    const loop = summary.controls.find((c) => c.kind === 'CollectionIteration');
    const choice = summary.controls.find((c) => c.kind === 'MultiWaySelection');
    expect(loop?.counts).toEqual({ decisions: 1, loops: 0, switches: 1 });
    expect(choice?.ancestors).toEqual([loop?.id]);
    expect(choice?.cases).toHaveLength(2);
    expect(choice?.defaultId).toBeTruthy();
    expect(choice?.evidenceIds).toEqual(
      repo.records.find((r) => r.kind === 'MultiWaySelection')?.evidenceIds,
    );
    expect(summary.incomplete).toBe(true);
    const caller = ControlStructure.project(repo, query('receipt'));
    expect(await project('receipt')).toEqual({ kind: 'ready', value: caller });
    expect(caller.counts).toEqual({ decisions: 1, loops: 0, switches: 0 });
    // A name-bound function in the raw TypeScript analysis is only a declaration.
    expect(caller.calls).toEqual([]);
    const context = { kind: 'application-resolution', id: 'transit', evidenceIds: [] } as const;
    const input = {
      ...repo,
      contexts: [context],
      records: repo.records.map((r) =>
        r.kind === 'TargetBinding' && r.callableId === summary.targetId
          ? { ...r, bindingLevel: 'implementation' as const, contextId: context.id }
          : r,
      ),
    };
    expect(ControlStructure.project(input, query('receipt')).calls).toEqual([]);
    const selected = {
      ...query('receipt'),
      context: { kind: 'selected', ids: [context.id] },
    } as const;
    const resolved = ControlStructure.project(input, selected);
    const budget = new StructureReadBudget({
      statements: 350,
      items: 60000,
      bytes: 10000000,
      timeoutMs: 5000,
      rows: 16000,
    });
    expect(
      await ControlStructure.read(new InMemoryStructureFacts(input, budget), selected, budget),
    ).toEqual({ kind: 'ready', value: resolved });
    expect(resolved.calls).toHaveLength(1);
    expect(resolved.calls[0]?.targetId).toBe(summary.targetId);
    expect(resolved.calls[0]?.bindingIds.length).toBeGreaterThan(0);
    expect(resolved.calls[0]?.placement.length).toBeGreaterThan(1);
    expect(caller.operations).toEqual([]);
  });
  it('does not disclose unsupported controls or infer an implementation from a name or declaration', () => {
    const scope = query('quote');
    const loop = repo.records.find((r) => r.kind === 'CollectionIteration');
    if (!loop) throw Error('Missing loop');
    const missing = ControlStructure.project(
      {
        ...repo,
        provenance: {
          ...repo.provenance,
          facts: repo.provenance.facts.filter((f) => f.subjectId !== loop.id),
        },
      },
      scope,
    );
    expect(missing.counts).toEqual({ decisions: 1, loops: 0, switches: 0 });
    expect(missing.incomplete).toBe(true);
    const declared = ControlStructure.project(
      {
        ...repo,
        records: repo.records.filter(
          (r) => r.kind !== 'TargetBinding' || r.bindingLevel === 'declared',
        ),
      },
      query('receipt'),
    );
    expect(declared.calls).toEqual([]);
    expect(() => ControlStructure.project(board, scope)).toThrow();
    expect(() =>
      ControlStructure.project(repo, { ...scope, context: { kind: 'selected', ids: ['stale'] } }),
    ).toThrow();
  });
  it('retains the operation binding and distinct implementation in the recorded system', async () => {
    const owner = ControlStructure.project(board, query('PATCH', board));
    expect(await project('PATCH', board)).toEqual({ kind: 'ready', value: owner });
    expect(owner.counts).toEqual({ decisions: 3, loops: 0, switches: 0 });
    expect(owner.operations).toHaveLength(1);
    const service = ControlStructure.project(board, query('execute', board));
    expect(await project('execute', board)).toEqual({ kind: 'ready', value: service });
    expect(owner.calls.some((c) => c.targetId === service.targetId)).toBe(true);
    expect(service.counts).toEqual({ decisions: 2, loops: 1, switches: 1 });
    const selection = service.controls.find((c) => c.kind === 'MultiWaySelection');
    expect(selection?.defaultId).toBeUndefined();
    expect(selection?.cases).toHaveLength(2);
    const call = owner.calls.find((c) => c.targetId === service.targetId);
    if (!call || !selection?.cases?.[0]) throw Error('Missing fixture support.');
    const withoutProof = {
      ...board,
      provenance: {
        ...board.provenance,
        associations: board.provenance.associations.filter(
          (a) => a.associationId !== owner.operations[0]?.supportId,
        ),
        facts: board.provenance.facts.filter(
          (f) => !call.bindingIds.includes(f.subjectId) && f.subjectId !== selection.cases?.[0],
        ),
      },
    };
    const handler = ControlStructure.project(withoutProof, query('PATCH', board));
    expect(handler.operations).toEqual([]);
    expect(handler.calls.some((c) => c.targetId === service.targetId)).toBe(false);
    expect(handler.counts).toEqual(owner.counts);
    const partial = ControlStructure.project(withoutProof, query('execute', board));
    expect(partial.controls.find((c) => c.id === selection.id)?.cases).toHaveLength(1);
    expect(partial.incomplete).toBe(true);
    expect((await project('execute', board, 1)).kind).toBe('failed');
  });
});
