import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WorkflowAccess, type WorkflowAccessQuery } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const snapshot = new TypeScriptSirAnalysis()
  .extract({
    origin: { repository: 'example/shipping', revision: '4'.repeat(40) },
    startedAt: '2026-12-05T00:00:00Z',
    files: [
      {
        path: 'packages.ts',
        bytes: Buffer.from(`
      import {DatabaseSync} from 'node:sqlite';
      const db=new DatabaseSync(':memory:');
      db.exec('CREATE TABLE parcels (id INTEGER PRIMARY KEY)');
      export function load(){return db.prepare('SELECT * FROM parcels').all();}
      export function inspect(){db.exec('SELECT * FROM parcels');}
      export function discard(){const q=db.prepare('DELETE FROM parcels'); q.run();}
      export function ship(){db.prepare('INSERT INTO parcels VALUES (1)').run();}
    `),
      },
      {
        path: 'jobs.ts',
        bytes: Buffer.from(`
      import {load,inspect,discard as cleanup,ship} from './packages';
      function archive(apply:boolean){const items=load(); if(apply)cleanup(); return items;}
      export function cycle(flag:boolean){return archive(flag);}
      export function early(){return load();ship();}
      export function recursive(stop:boolean){if(stop)return load();return recursive(true);}
      export function opaque(){with({}){ship();}}
      export function unreachable(){
        if(false) ship();
        if(2 < 1) cleanup();
        if(!false) return inspect(); else ship();
      }
      export function dispatch(){switch (2) {case 1: ship();break;case 2: return inspect();default: cleanup();}}
      export function fixed(){const enabled=false; if(enabled)ship(); if(undefined)cleanup(); return inspect();}
      export function empty(){for(const id of [])ship(); for(const c of '')cleanup(); return inspect();}
      export function shadow(undefined:boolean){if(undefined) ship();}
      export function growing(){const tasks=[]; tasks.push(1); for (const id of tasks) ship();}
    `),
      },
    ],
  })
  .candidate();
const board = new SirSnapshotSchema().decode(
  readFileSync(
    new URL('../../../storybook/fixtures/taskboard/taskboard.draft4.sir.json', import.meta.url),
    'utf8',
  ),
);
function select(
  name: string,
  input = snapshot,
  context: WorkflowAccessQuery['context'] = { kind: 'contextless' },
): WorkflowAccessQuery {
  const owner = input.records.find(
    (r) => (r.kind === 'Callable' || r.kind === 'Operation') && r.descriptiveName === name,
  );
  if (!owner) throw Error('Missing workflow');
  return { snapshotId: input.snapshotId, targetId: owner.id, context };
}
async function read(query: WorkflowAccessQuery, input = snapshot, rows = 16000) {
  const budget = new StructureReadBudget({
    statements: 350,
    items: 60000,
    bytes: 10000000,
    timeoutMs: 5000,
    rows,
  });
  return WorkflowAccess.read(new InMemoryStructureFacts(input, budget), query, budget);
}
describe('workflow SQL access', () => {
  it.each(['unreachable', 'dispatch', 'fixed', 'empty'])(
    'excludes impossible literal paths in %s on both readers',
    async (entry) => {
      const query = select(entry);
      const projected = WorkflowAccess.project(snapshot, query);
      expect(projected.reads.map((site) => site.action)).toEqual(['read']);
      expect(projected.writes).toEqual([]);
      expect(projected.incomplete).toBe(entry === 'empty');
      expect(await read(query)).toEqual({ kind: 'ready', value: projected });
    },
  );
  it.each(['shadow', 'growing'])('preserves a possible write for %s', async (entry) => {
    const query = select(entry);
    const projected = WorkflowAccess.project(snapshot, query);
    expect(projected.writes.map((site) => site.action)).toEqual(['insert']);
    expect(await read(query)).toEqual({ kind: 'ready', value: projected });
  });
  it.each([
    "Object.getPrototypeOf(db.prepare('SELECT * FROM parcels')).run=()=>{};",
    "const prepared=db.prepare('SELECT * FROM parcels'); Reflect.getPrototypeOf(prepared).run=()=>{};",
    "const {DatabaseSync:Alias}=require('node:sqlite'); Alias.prototype.exec=()=>{};",
  ])('does not trust a shared SQLite prototype after %s', async (replacement) => {
    const example = new TypeScriptSirAnalysis()
      .extract({
        origin: { repository: 'example/shipping', revision: '8'.repeat(40) },
        startedAt: '2026-12-05T00:00:00Z',
        files: [
          {
            path: 'packages.ts',
            bytes: Buffer.from(`
        import { DatabaseSync } from 'node:sqlite';
        const db = new DatabaseSync(':memory:');
        db.exec('CREATE TABLE parcels (id INTEGER PRIMARY KEY)');
        ${replacement}
        export function remove(){db.prepare('DELETE FROM parcels').run();}
      `),
          },
        ],
      })
      .candidate();
    const query = select('remove', example);
    const projected = WorkflowAccess.project(example, query);
    expect(projected.writes).toEqual([]);
    expect(projected.incomplete).toBe(true);
    expect(await read(query, example)).toEqual({ kind: 'ready', value: projected });
  });
  it('keeps same-named implementations on different allocations separate in a fresh repository', async () => {
    const example = new TypeScriptSirAnalysis()
      .extract({
        origin: { repository: 'example/quotas', revision: '7'.repeat(40) },
        startedAt: '2026-12-05T00:00:00Z',
        files: [
          {
            path: 'meters.ts',
            bytes: Buffer.from(`
        import { DatabaseSync } from 'node:sqlite';
        const meter=new DatabaseSync(':memory:');
        meter.exec('CREATE TABLE counters (v INTEGER)');
        interface Strategy { apply(): unknown }
        class Increment implements Strategy { apply(){return meter.prepare('UPDATE counters SET v = ?').run(1);} }
        class Preview implements Strategy { apply(){return meter.prepare('SELECT v FROM counters').all();} }
        class Job {
          constructor(private readonly strategy:Strategy){}
          run(){return this.strategy.apply();}
        }
        const live=new Job(new Increment());
        const preview=new Job(new Preview());
        export function charge(){return live.run();}
        export function simulate(){return preview.run();}
      `),
          },
        ],
      })
      .candidate();
    expect(example.contexts).toHaveLength(2);
    for (const name of ['charge', 'simulate']) {
      const outcomes = [];
      for (const { id } of example.contexts) {
        const query = select(name, example, { kind: 'selected', ids: [id] });
        const result = WorkflowAccess.project(example, query);
        expect(await read(query, example)).toEqual({ kind: 'ready', value: result });
        outcomes.push(...result.reads, ...result.writes);
      }
      expect(outcomes.map((site) => site.action)).toEqual(
        name === 'charge' ? ['update'] : ['read'],
      );
      expect(
        await read(
          select(name, example, { kind: 'selected', ids: example.contexts.map((c) => c.id) }),
          example,
        ),
      ).toEqual({ kind: 'failed', reason: 'incompatible-contexts' });
    }
  });
  it('joins real call bindings, control witnesses and execution sites, independent of record order', async () => {
    const query = select('cycle');
    const full = WorkflowAccess.project(snapshot, query);
    expect(full.reads.map((s) => s.tableName)).toEqual(['parcels']);
    expect(full.writes.map((s) => s.action)).toEqual(['delete']);
    const [write] = full.writes;
    if (!write) throw Error('Missing deletion.');
    expect(write.steps.map((s) => s.callerName)).toEqual(['cycle', 'archive', 'discard']);
    expect(write.steps[1]?.guards).toContainEqual(
      expect.objectContaining({ expression: 'apply', polarity: true }),
    );
    expect(write.steps.every((s) => s.transitionIds.length > 0)).toBe(true);
    expect(write.contribution.modality).toBe('potential-effect');
    expect(await read(query)).toEqual({ kind: 'ready', value: full });
    expect(
      WorkflowAccess.project(
        {
          ...snapshot,
          records: snapshot.records.toReversed(),
          associations: snapshot.associations.toReversed(),
        },
        query,
      ),
    ).toEqual(full);
    expect(await read(query, snapshot, 1)).toEqual({ kind: 'failed', reason: 'reader-limit' });
    expect(await read({ ...query, snapshotId: board.snapshotId })).toEqual({
      kind: 'failed',
      reason: 'unavailable',
    });
  });
  it('does not cross returns, unknown segments, missing witnesses or a mere declaration', () => {
    for (const name of ['opaque', 'early', 'recursive'])
      expect(WorkflowAccess.project(snapshot, select(name)).writes).toEqual([]);
    expect(WorkflowAccess.project(snapshot, select('opaque')).gapIds.length).toBeGreaterThan(0);
    expect(WorkflowAccess.project(snapshot, select('recursive')).reads).toHaveLength(1);
    const query = select('cycle');
    const [write] = WorkflowAccess.project(snapshot, query).writes;
    const hop = write?.steps[1];
    if (!write || !hop) throw Error('Missing checked call to cleanup.');
    const witness = hop.binding?.witness;
    if (witness?.kind !== 'binding') throw Error('Missing call binding');
    for (const missing of [
      write.invocationId,
      witness.bindingIds[0],
      hop.transitionIds.at(-1),
      hop.guards[0]?.id,
      write.statementId,
    ]) {
      const input = {
        ...snapshot,
        provenance: {
          ...snapshot.provenance,
          facts: snapshot.provenance.facts.filter((f) => f.subjectId !== missing),
          associations: snapshot.provenance.associations.filter((a) => a.associationId !== missing),
        },
      };
      const result = WorkflowAccess.project(input, query);
      expect(result.writes).toEqual([]);
      expect(result.reads).toHaveLength(1);
      expect(result.incomplete).toBe(true);
    }
  });
  it('rejects reversed branch polarity, unknown contexts and an unrelated entry', async () => {
    const query = select('cycle');
    const guard = WorkflowAccess.project(snapshot, query).writes[0]?.steps[1]?.guards[0];
    if (!guard) throw Error('Missing dispatch guard.');
    const swapped = {
      ...snapshot,
      records: snapshot.records.map((row) =>
        row.kind === 'ControlFlowTransition' && row.guardId === guard.id
          ? {
              ...row,
              transitionKind:
                row.transitionKind === 'true' ? ('false' as const) : ('true' as const),
            }
          : row,
      ),
    };
    const result = WorkflowAccess.project(swapped, query);
    expect(result.writes).toEqual([]);
    expect(result.reads).toHaveLength(1);
    expect(result.incomplete).toBe(true);
    expect(await read({ ...query, context: { kind: 'selected', ids: ['unknown'] } })).toEqual({
      kind: 'failed',
      reason: 'unknown-context',
    });
    const [access] = result.reads;
    if (!access) throw Error('Missing independent read.');
    expect(await read({ ...query, targetId: access.tableId })).toEqual({
      kind: 'failed',
      reason: 'invalid-selection',
    });
  });
  it.each([
    ['Retrieve project tasks', 41, ['project_members', 'sessions', 'tasks'], []],
    ['Create task', 58, ['project_members', 'sessions'], ['insert']],
    ['Apply task operations', 71, ['project_members', 'sessions', 'tasks'], ['update']],
  ] as const)(
    'scopes %s to the checked ingress, including the guarded save',
    async (name, line, tables, actions) => {
      const context = board.contexts.find(
        (c) =>
          c.kind === 'application-resolution' &&
          c.evidenceIds.some((id) =>
            board.records.some(
              (r) => r.id === id && r.kind === 'SourceSpan' && r.startLine === line,
            ),
          ),
      );
      if (!context) throw Error('Missing ingress');
      const query = select(name, board, { kind: 'selected', ids: [context.id] });
      const result = WorkflowAccess.project(board, query);
      expect(result.reads.map((r) => r.tableName).sort()).toEqual(tables);
      expect(result.writes.map((r) => r.action)).toEqual(actions);
      expect(await read(query, board)).toEqual({ kind: 'ready', value: result });
      if (line === 71) {
        const [update] = result.writes;
        if (!update) throw Error('Missing update.');
        expect(update.steps.map((s) => s.callerName)).toEqual(['PATCH', 'execute', 'saveAll']);
        expect(update.steps[1]?.guards.map((g) => [g.expression, g.polarity])).toEqual([
          ['processed > 0', true],
          ['!command.dryRun', true],
        ]);
        expect(result.gapIds.length).toBeGreaterThan(0);
        expect(
          board.records.find((r) => r.id === update.steps.at(-1)?.evidenceIds[0]),
        ).toMatchObject({ path: 'src/database.ts', startLine: 43 });
      }
      const global = WorkflowAccess.project(board, select(name, board));
      expect(global.reads.map((r) => r.tableName).sort()).toEqual(['project_members', 'sessions']);
      expect(global.writes).toEqual([]);
      expect(global.scopeId).not.toBe(result.scopeId);
      const swapped = {
        ...board,
        contexts: board.contexts.map((c) => (c.id === context.id ? { ...c, evidenceIds: [] } : c)),
      };
      expect(WorkflowAccess.project(swapped, query).writes).toEqual([]);
      for (const other of board.contexts.filter(
        (c) => c.kind === 'application-resolution' && c.id !== context.id,
      )) {
        const wrong = WorkflowAccess.project(
          board,
          select(name, board, { kind: 'selected', ids: [other.id] }),
        );
        expect(wrong.reads.map((r) => r.tableName).sort()).toEqual(['project_members', 'sessions']);
        expect(wrong.writes).toEqual([]);
      }
    },
  );
});
