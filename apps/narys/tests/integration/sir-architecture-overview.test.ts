import { expect, it } from 'vitest';
import {
  ArchitectureOverview,
  type OverviewQuery,
  type OverviewScope,
} from '@narys/projection/engine';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { ScopedStructureFixture } from '../support/scoped-structure-fixture';

it.skipIf(!process.env.NARYS_JENA_BIN || !process.env.NARYS_SIR_ONTOLOGY_DIR)(
  'pages one seal by kind, membership and written reference with restricted PostgreSQL privileges',
  async () => {
    const admitted = await ScopedStructureFixture.admitted(
      new Map([
        ['package.json', Buffer.from('{"dependencies":{"next":"16"}}')],
        [
          'app/api/public/route.ts',
          Buffer.from(
            "import {rate} from '../../../quote'; import {tax} from '../../../tax'; export function GET(){return Response.json(rate()+tax())}",
          ),
        ],
        ['quote.ts', Buffer.from('export function rate(){return 4}')],
        ['tax.ts', Buffer.from('export function tax(){return 1}')],
      ]),
    );
    const snapshot = admitted.serialize();
    const database = await PostgresTestDatabase.create();
    const browser = PostgresDatabase.open(await database.scopedReaderConnection());
    try {
      await ScopedStructureFixture.publish(database.db, admitted);
      const store = new PostgresStructureReads(browser.db, new SirSnapshotSchema());
      await store.requireReadPrivileges();
      const resolved = await store.resolve(
        ScopedStructureFixture.workspaceId,
        snapshot.snapshotId,
        ScopedStructureFixture.budget(),
      );
      if (resolved.kind !== 'ready') throw Error(resolved.reason);
      const seal = resolved.value;
      const compare = async (scope: OverviewScope) => {
        let cursor: string | undefined;
        const seen = new Set<string>();
        do {
          const query: OverviewQuery = {
            snapshotId: snapshot.snapshotId,
            context: { kind: 'contextless' },
            scope,
            limit: 1,
            ...(cursor && { cursor }),
          };
          const budget = ScopedStructureFixture.budget();
          const expected = await ArchitectureOverview.read(
            new InMemoryStructureFacts(snapshot, budget),
            query,
            budget,
            ScopedStructureFixture.paging,
          );
          if (expected.kind !== 'ready') throw Error(expected.reason);
          const sqlBudget = ScopedStructureFixture.budget();
          const actual = await store.read(seal, sqlBudget, (reader) =>
            ArchitectureOverview.read(reader, query, sqlBudget, ScopedStructureFixture.paging),
          );
          expect(actual).toEqual(expected);
          expect(seen.has(expected.value.pageId)).toBe(false);
          seen.add(expected.value.pageId);
          cursor = expected.value.nextCursor;
        } while (cursor);
        return seen.size;
      };
      const app = snapshot.records.find((r) => r.kind === 'Application');
      const route = snapshot.records.find(
        (r) => r.kind === 'SourceModule' && r.descriptiveName === 'app/api/public/route.ts',
      );
      if (!app || !route) throw Error('Missing compiler registration');
      expect(await compare({ kind: 'overview' })).toBe(1);
      expect(await compare({ kind: 'capabilities', anchorId: app.id })).toBe(1);
      expect(await compare({ kind: 'modules' })).toBe(3);
      expect(await compare({ kind: 'references', anchorId: route.id })).toBe(2);
      const small = ScopedStructureFixture.budget(1);
      expect(
        await store.read(seal, small, (reader) =>
          ArchitectureOverview.read(
            reader,
            {
              snapshotId: snapshot.snapshotId,
              context: { kind: 'contextless' },
              scope: { kind: 'modules' },
            },
            small,
            ScopedStructureFixture.paging,
          ),
        ),
      ).toMatchObject({ kind: 'failed', reason: 'reader-limit' });
    } finally {
      await browser.close();
      await database.close();
    }
  },
);
