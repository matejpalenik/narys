import { expect, it } from 'vitest';
import { ControlStructure, SqlAccess, WorkflowAccess } from '@narys/projection/engine';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { ScopedStructureFixture } from '../support/scoped-structure-fixture';

it.skipIf(!process.env.NARYS_JENA_BIN || !process.env.NARYS_SIR_ONTOLOGY_DIR)(
  'finds only direct effects for the selected table through the restricted PostgreSQL reader',
  async () => {
    const source = new Map([
      [
        'allocation.ts',
        Buffer.from(`import {DatabaseSync} from 'node:sqlite';
      export const db=new DatabaseSync(':memory:');
      db.exec('CREATE TABLE labels (id INTEGER PRIMARY KEY, title TEXT)');
      const log=new DatabaseSync(':memory:');
      log.exec('CREATE TABLE labels (id INTEGER PRIMARY KEY, title TEXT)');
      log.prepare('DELETE FROM labels');`),
      ],
      [
        'queries.ts',
        Buffer.from(`import {db as store} from './allocation';
      export function list(){return store.prepare('SELECT * FROM labels').all();}
      export function rename(){store.prepare('UPDATE labels SET title = ? WHERE id = ?').run('changed',1);}
      export function remove(){store.prepare('DELETE FROM labels WHERE id = ?').run(1);}
      export function lookup(sql:string){return store.prepare(sql);}
      export function change(apply:boolean){const rows=list();if(apply && rows)rename();if(false) remove();return rows;}
      `),
      ],
    ]);
    const admitted = await ScopedStructureFixture.admitted(source);
    const snapshot = admitted.serialize();
    const resource = snapshot.records.find(
      (r) => r.kind === 'DataResource' && r.descriptiveName === 'db',
    );
    const target = snapshot.records.find(
      (r) =>
        r.kind === 'sql_database.Table' &&
        snapshot.associations.some(
          (link) => link.sourceId === resource?.id && link.targetId === r.id,
        ),
    );
    if (!target) throw Error('Missing selected table.');
    const query = {
      targetId: target.id,
      snapshotId: snapshot.snapshotId,
      context: { kind: 'contextless' },
    } as const;
    const full = SqlAccess.project(snapshot, query);
    expect(full.reads.map((s) => s.action)).toEqual(['read']);
    expect(full.writes.map((s) => s.action).sort()).toEqual(['delete', 'update']);
    expect(full.gapIds).toHaveLength(1);
    const database = await PostgresTestDatabase.create();
    const browser = PostgresDatabase.open(await database.scopedReaderConnection());
    try {
      await ScopedStructureFixture.publish(database.db, admitted);
      const store = new PostgresStructureReads(browser.db, new SirSnapshotSchema());
      await store.requireReadPrivileges();
      const budget = ScopedStructureFixture.budget();
      const seal = await store.resolve(
        ScopedStructureFixture.workspaceId,
        snapshot.snapshotId,
        budget,
      );
      if (seal.kind !== 'ready') throw Error(seal.reason);
      const result = await store.read(seal.value, budget, (reader) =>
        SqlAccess.read(reader, query, budget),
      );
      expect(result).toEqual({ kind: 'ready', value: full });
      const change = snapshot.records.find(
        (row) => row.kind === 'Callable' && row.descriptiveName === 'change',
      );
      if (!change) throw Error('Missing workflow.');
      const selection = { ...query, targetId: change.id };
      const structure = ControlStructure.project(snapshot, selection);
      const rename = snapshot.records.find(
        (row) => row.kind === 'Callable' && row.descriptiveName === 'rename',
      );
      expect(structure.calls.some((call) => call.targetId === rename?.id)).toBe(true);
      const structureBudget = ScopedStructureFixture.budget();
      expect(
        await store.read(seal.value, structureBudget, (reader) =>
          ControlStructure.read(reader, selection, structureBudget),
        ),
      ).toEqual({ kind: 'ready', value: structure });
      const workflow = WorkflowAccess.project(snapshot, selection);
      expect(workflow.reads.map((r) => r.tableId)).toEqual([target.id]);
      expect(workflow.writes.map((r) => r.action)).toEqual(['update']);
      expect(workflow.writes[0]?.steps[0]?.guards[0]).toMatchObject({
        expression: 'apply',
        polarity: true,
      });
      const accessBudget = ScopedStructureFixture.budget();
      expect(
        await store.read(seal.value, accessBudget, (reader) =>
          WorkflowAccess.read(reader, selection, accessBudget),
        ),
      ).toEqual({ kind: 'ready', value: workflow });
      const small = ScopedStructureFixture.budget(1);
      expect(
        await store.read(seal.value, small, (reader) => SqlAccess.read(reader, query, small)),
      ).toMatchObject({ kind: 'failed', reason: 'reader-limit' });
    } finally {
      await browser.close();
      await database.close();
    }
  },
);
