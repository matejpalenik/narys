import { expect, it } from 'vitest';
import { DirectCallers } from '@narys/projection/engine';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { ScopedStructureFixture } from '../support/scoped-structure-fixture';

it.skipIf(!process.env.NARYS_JENA_BIN || !process.env.NARYS_SIR_ONTOLOGY_DIR)(
  'matches the complete caller set under a restricted PostgreSQL reader on one admitted seal',
  async () => {
    const source = new Map([
      ['rule.ts', Buffer.from('export function allowed(id: number) { return id !== 0; }')],
      [
        'queue.ts',
        Buffer.from(`
        import {allowed as check} from './rule';
        export function ingest(n: number) { return check(n) && check(n+1); }
        export function claim(n: number) { if (n) return check(n); return false; }
      `),
      ],
      [
        'other.ts',
        Buffer.from(
          'function allowed() {return false;} export function preview() {return allowed();}',
        ),
      ],
    ]);
    const admitted = await ScopedStructureFixture.admitted(source);
    const snapshot = admitted.serialize();
    const target = snapshot.records.find(
      (r) =>
        r.kind === 'Callable' &&
        r.callableName === 'allowed' &&
        snapshot.records.some(
          (s) => s.id === r.evidenceIds[0] && s.kind === 'SourceSpan' && s.path === 'rule.ts',
        ),
    );
    if (!target) throw Error('Missing rule');
    const query = {
      targetId: target.id,
      snapshotId: snapshot.snapshotId,
      context: { kind: 'contextless' },
    } as const;
    const full = DirectCallers.project(snapshot, query);
    expect(full.callers.map((c) => [c.name, c.sites.length]).sort()).toEqual([
      ['claim', 1],
      ['ingest', 2],
    ]);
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
        DirectCallers.read(reader, query, budget),
      );
      expect(result).toEqual({ kind: 'ready', value: full });
      const small = ScopedStructureFixture.budget(1);
      expect(
        await store.read(seal.value, small, (reader) => DirectCallers.read(reader, query, small)),
      ).toMatchObject({ kind: 'failed', reason: 'reader-limit' });
    } finally {
      await browser.close();
      await database.close();
    }
  },
);
