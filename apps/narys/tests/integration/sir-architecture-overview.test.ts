import { expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { PostgresSirRows } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-rows';
import { ProjectionWire } from '@narys/projection/wire';
import type { AccessGrant } from '@narys/shared/architecture';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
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
      const snapshots = await ScopedStructureFixture.publish(database.db, admitted);
      const { rows } = await database.db.execute<{ explicit: number }>(sql`
        SELECT count(*)::int AS explicit FROM sir_assertion WHERE kind = 'fact'`);
      expect(rows[0]?.explicit).toBeLessThan(snapshot.provenance.facts.length);
      expect((await snapshots.active(ScopedStructureFixture.workspaceId))?.snapshotId).toBe(
        snapshot.snapshotId,
      );
      const restore = vi
        .spyOn(PostgresSirRows.prototype, 'read')
        .mockRejectedValue(Error('Overview must never restore the entire snapshot'));
      const store = new PostgresStructureReads(browser.db, new SirSnapshotSchema());
      await store.requireReadPrivileges();
      const resolved = await store.resolve(
        ScopedStructureFixture.workspaceId,
        snapshot.snapshotId,
        ScopedStructureFixture.budget(),
      );
      if (resolved.kind !== 'ready') throw Error(resolved.reason);
      const seal = resolved.value;
      const subject = snapshot.records.find(
        (r) => r.kind === 'ControlFlowTransition' && r.evidenceIds.length > 0,
      );
      if (!subject) throw Error('Missing local evidence');
      const lookup = { subjectIds: [subject.id], associationIds: [] };
      const expectedFacts = snapshot.provenance.facts.filter(
        (fact) => fact.subjectId === subject.id,
      );
      const load = (control: ReturnType<typeof ScopedStructureFixture.budget>) =>
        store.read(seal, control, async (reader) => ({
          kind: 'ready',
          value: (await reader.provenance(lookup)).facts,
        }));
      const exact = await load(ScopedStructureFixture.budget());
      if (exact.kind !== 'ready') throw Error(exact.reason);
      expect(exact.value).toHaveLength(expectedFacts.length);
      expect(exact.value).toEqual(expect.arrayContaining(expectedFacts));
      const limited = ScopedStructureFixture.budget();
      limited.charge('items', limited.remaining('items') - expectedFacts.length);
      expect(await load(limited)).toEqual({ kind: 'failed', reason: 'reader-limit' });
      // A single record row cannot allow its assertion, support and evidence rows
      // to bypass a read limit intended to produce a bounded continuation.
      expect(await load(ScopedStructureFixture.budget(expectedFacts.length + 5))).toEqual({
        kind: 'failed',
        reason: 'reader-limit',
      });
      expect(seal.seal.verifierVersion).toBe(2);

      const reads = new SirWorkspaceReads(
        new ProjectionWire(),
        snapshots,
        ScopedStructureFixture.paging.cursorSecret,
        undefined,
        store,
      );
      const grant: AccessGrant = {
        workspaceId: ScopedStructureFixture.workspaceId,
        repositoryId: ScopedStructureFixture.origin.repository,
        sessionId: 'session',
        userId: 'owner',
        role: 'maintainer',
        bootstrapMaintainer: false,
        sessionExpiresAt: Date.now() + 60000,
        repositoryVerifiedAt: Date.now(),
      };
      const authorize = vi.fn(() => Promise.resolve(Date.now() + 60000));
      const scoped = () => ({ control: ScopedStructureFixture.budget(), now: Date.now, authorize });
      const full = vi.spyOn(snapshots, 'find');
      const view = await reads.overview(grant, { scope: { kind: 'overview' } }, scoped());
      expect(view?.snapshotId).toBe(snapshot.snapshotId);
      expect(view?.entries.map((item) => item.node.recordKind)).toContain('Application');
      expect(authorize).toHaveBeenCalledTimes(2);
      expect(authorize).toHaveBeenCalledWith(ScopedStructureFixture.origin);
      expect(
        await reads.overview(
          { ...grant, repositoryId: 'another/repository' },
          { scope: { kind: 'overview' } },
          scoped(),
        ),
      ).toBeUndefined();
      authorize.mockResolvedValueOnce(Date.now() + 60000).mockResolvedValueOnce(0);
      expect(
        await reads.overview(
          grant,
          { scope: { kind: 'modules' }, snapshotId: snapshot.snapshotId },
          scoped(),
        ),
      ).toBeUndefined();
      expect(full).not.toHaveBeenCalled();
      expect(restore).not.toHaveBeenCalled();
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
      expect(restore).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
      await browser.close();
      await database.close();
    }
  },
);
