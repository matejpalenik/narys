import { describe, expect, it } from 'vitest';
import { SqlAccess } from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { StructureReadBudget } from '@narys/projection/structural-projection-read';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const snapshot = new TypeScriptSirAnalysis()
  .extract({
    origin: { repository: 'example/catalog', revision: '4'.repeat(40) },
    startedAt: '2026-12-05T00:00:00Z',
    files: [
      {
        path: 'catalog.ts',
        bytes: Buffer.from(`
    import {DatabaseSync} from 'node:sqlite';
    const inventory=new DatabaseSync(':memory:');
    const mirror=new DatabaseSync(':memory:');
    inventory.exec('CREATE TABLE skus (id INTEGER PRIMARY KEY); CREATE TABLE bins (id INTEGER)');
    mirror.exec('CREATE TABLE skus (id INTEGER PRIMARY KEY)');
    inventory.prepare('SELECT * FROM skus');
    inventory.prepare('SELECT * FROM skus');
    inventory.prepare('UPDATE skus SET id = ? WHERE id = ?');
    inventory.prepare('INSERT INTO skus VALUES (?)');
    inventory.prepare('DELETE FROM skus WHERE id = ?');
    inventory.prepare('SELECT ' + column + ' FROM skus');
    mirror.prepare('DELETE FROM skus');
    function check(ready:boolean){if(ready)return 1;return 0;}
  `),
      },
    ],
  })
  .candidate();
const db = snapshot.records.find(
  (r) => r.kind === 'DataResource' && r.descriptiveName === 'inventory',
);
const table = snapshot.records
  .filter((r) => r.kind === 'sql_database.Table')
  .find(
    (r) =>
      r.descriptiveName === 'skus' &&
      snapshot.associations.some((a) => a.sourceId === db?.id && a.targetId === r.id),
  );
if (!table) throw Error('Missing selected table.');
const query = {
  snapshotId: snapshot.snapshotId,
  targetId: table.id,
  context: { kind: 'contextless' },
} as const;
async function read(
  rows = 6000,
  input = snapshot,
  selection: Parameters<typeof SqlAccess.read>[1] = query,
  signal?: AbortSignal,
) {
  const budget = new StructureReadBudget(
    { statements: 150, items: 16000, bytes: 6000000, timeoutMs: 5000, rows },
    signal,
  );
  return SqlAccess.read(new InMemoryStructureFacts(input, budget), selection, budget);
}
describe('project SQL access for one relation', () => {
  it('preserves repeated statements, qualifiers and supported potential effects in a complete scoped read', async () => {
    const full = SqlAccess.project(snapshot, query);
    expect(await read()).toEqual({ kind: 'ready', value: full });
    expect(full.reads.map((s) => s.action)).toEqual(['read', 'read']);
    expect(full.writes.map((s) => s.action).sort()).toEqual(['delete', 'insert', 'update']);
    expect(full.gapIds).toHaveLength(1);
    const sites = [...full.reads, ...full.writes];
    expect(new Set(sites.map((s) => s.statementId)).size).toBe(5);
    for (const s of sites) {
      expect(s.contribution).toMatchObject({
        sourceId: s.statementId,
        targetId: query.targetId,
        modality: 'potential-effect',
        witness: { kind: 'qualified', recordKind: 'sql_database.StatementEffect' },
      });
      expect(s.evidenceIds.length).toBeGreaterThan(0);
    }
    expect(
      SqlAccess.project(
        {
          ...snapshot,
          records: snapshot.records.toReversed(),
          associations: snapshot.associations.toReversed(),
        },
        query,
      ),
    ).toEqual(full);
  });
  it('keeps the guard witness only in its applicable context and withholds an unsupported guard', async () => {
    const guard = snapshot.records.find((row) => row.kind === 'GuardCondition');
    if (!guard) throw Error('Missing test condition.');
    const context = { kind: 'application-resolution', id: 'warehouse', evidenceIds: [] } as const;
    const input = {
      ...snapshot,
      contexts: [context],
      records: snapshot.records.map((row) => {
        if (row.kind === 'GuardCondition') return { ...row, contextId: context.id };
        if (
          row.kind !== 'sql_database.StatementEffect' ||
          row.extensions?.['sql_database.actionKind']?.[0] !== 'update'
        )
          return row;
        return {
          ...row,
          extensions: { ...row.extensions, 'sql_database.guardCondition': [guard.id] },
        };
      }),
    };
    const global = SqlAccess.project(input, query);
    expect(global.writes.map((s) => s.action).sort()).toEqual(['delete', 'insert']);
    expect(await read(6000, input)).toEqual({ kind: 'ready', value: global });
    const selection = { ...query, context: { kind: 'selected' as const, ids: [context.id] } };
    const selected = SqlAccess.project(input, selection);
    expect(selected.scopeId).not.toEqual(global.scopeId);
    expect(selected.writes.find((s) => s.action === 'update')?.contribution.qualifierIds).toEqual([
      guard.id,
    ]);
    expect(await read(6000, input, selection)).toEqual({ kind: 'ready', value: selected });
    const unsupported = {
      ...input,
      provenance: {
        ...snapshot.provenance,
        facts: snapshot.provenance.facts.filter((f) => f.subjectId !== guard.id),
      },
    };
    expect(SqlAccess.project(unsupported, selection).writes).toEqual(global.writes);
  });
  it('does not fill in missing proof, guess a target by name or turn an incomplete read into zero', async () => {
    const missing = { ...snapshot, provenance: { ...snapshot.provenance, associations: [] } };
    expect(SqlAccess.project(missing, query).writes).toEqual([]);
    const ambiguous = {
      ...snapshot,
      records: snapshot.records.map((row) =>
        row.kind === 'sql_database.TargetReference'
          ? {
              ...row,
              extensions: {
                ...row.extensions,
                'sql_database.resolvesTo': [query.targetId, query.targetId],
              },
            }
          : row,
      ),
    };
    expect(SqlAccess.project(ambiguous, query).reads).toEqual([]);
    expect(await read(0)).toEqual({ kind: 'failed', reason: 'reader-limit' });
    expect(await read(5000, snapshot, query, AbortSignal.abort())).toEqual({
      kind: 'failed',
      reason: 'cancelled',
    });
    expect(await read(5000, snapshot, { ...query, targetId: snapshot.sourceRevisionId })).toEqual({
      kind: 'failed',
      reason: 'invalid-selection',
    });
    expect(
      await read(5000, snapshot, { ...query, context: { kind: 'selected', ids: ['missing'] } }),
    ).toEqual({ kind: 'failed', reason: 'unknown-context' });
    expect(
      await read(5000, snapshot, {
        ...query,
        snapshotId: ('urn:narys:sir:snapshot:' + 'a'.repeat(64)) as typeof snapshot.snapshotId,
      }),
    ).toEqual({ kind: 'failed', reason: 'unavailable' });
    const empty = snapshot.records.find(
      (r) => r.kind === 'sql_database.Table' && r.descriptiveName === 'bins',
    );
    if (!empty) throw Error('Missing empty relation.');
    expect(await read(5000, snapshot, { ...query, targetId: empty.id })).toMatchObject({
      kind: 'ready',
      value: { reads: [], writes: [] },
    });
  });
});
