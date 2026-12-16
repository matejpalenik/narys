import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BranchNavigation, ControlStructure, InlineBranches } from '@narys/projection/engine';
import { SirLocalOrigins } from '@narys/semantic-model/domain/sir-local-origins';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { TypeScriptLocalValues } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-local-values';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { ScopedStructureFixture } from '../support/scoped-structure-fixture';

it.skipIf(!process.env.NARYS_JENA_BIN || !process.env.NARYS_SIR_ONTOLOGY_DIR)(
  'matches admitted branch paths and gaps for the parcel repository in a restricted PostgreSQL read',
  async () => {
    const path = 'src/dispatch.ts';
    const bytes = readFileSync(
      new URL('../../../storybook/fixtures/parcel/' + path, import.meta.url),
    );
    const revision = CanonicalIdentity.sha256(
      CanonicalIdentity.serialize([[path, CanonicalIdentity.sha256(bytes)]]),
    );
    const primary = { repository: 'fixture/parcel', revision: 'sha256:' + revision };
    const files = new Map([[path, bytes]]);
    const admitted = await ScopedStructureFixture.admitted(files, primary);
    const origins = new SirLocalOrigins(
      { primary, dependencies: [], source: { read: (_, file) => files.get(file) } },
      new TypeScriptLocalValues(),
    );
    const snapshot = admitted.serialize();
    const database = await PostgresTestDatabase.create();
    const browser = PostgresDatabase.open(await database.scopedReaderConnection());
    try {
      await ScopedStructureFixture.publish(database.db, admitted);
      const store = new PostgresStructureReads(browser.db, new SirSnapshotSchema());
      await store.requireReadPrivileges();
      const seal = await store.resolve(
        ScopedStructureFixture.workspaceId,
        snapshot.snapshotId,
        ScopedStructureFixture.budget(),
      );
      if (seal.kind !== 'ready') throw Error(seal.reason);
      const counts = [];
      for (const row of snapshot.records) {
        if (row.kind !== 'Decision' && row.kind !== 'MultiWaySelection') continue;
        const query = {
          targetId: row.id,
          snapshotId: snapshot.snapshotId,
          context: { kind: 'contextless' },
        } as const;
        const owner = { ...query, targetId: row.ownerId };
        const structure = ControlStructure.project(snapshot, owner);
        const limits = ScopedStructureFixture.budget();
        expect(
          await store.read(seal.value, limits, (reader) =>
            ControlStructure.read(reader, owner, limits),
          ),
        ).toEqual({ kind: 'ready', value: structure });
        expect(structure.controls.some((c) => c.id === row.id)).toBe(true);
        const full = BranchNavigation.project(snapshot, query);
        const budget = ScopedStructureFixture.budget();
        const scoped = await store.read(seal.value, budget, (reader) =>
          BranchNavigation.read(reader, query, budget),
        );
        expect(scoped).toEqual({ kind: 'ready', value: full });
        if (scoped.kind !== 'ready') throw Error('Missing scoped branch result');
        const withOrigins = BranchNavigation.project(snapshot, query, origins);
        expect(withOrigins.paths).toEqual(full.paths);
        const span = snapshot.records.find((r) => r.id === row.evidenceIds[0]);
        if (span?.kind !== 'SourceSpan') throw Error('Missing selection span');
        const expected = new Map([
          [6, { name: 'service', line: 5 }],
          [16, { name: 'paid', line: 5 }],
          [21, { name: 'delay', line: 20 }],
        ]).get(span.startLine);
        if (!expected) throw Error('Unexpected Parcel choice');
        expect(withOrigins.references).toMatchObject([
          { name: expected.name, steps: [{ ...expected, kind: 'parameter' }] },
        ]);
        const originBudget = ScopedStructureFixture.budget();
        expect(
          await store.read(seal.value, originBudget, (reader) =>
            BranchNavigation.read(reader, query, originBudget, origins),
          ),
        ).toEqual({ kind: 'ready', value: withOrigins });
        const recordIds = new Set(
          snapshot.records.flatMap((record) =>
            'ownerId' in record &&
            record.ownerId === row.ownerId &&
            ['Decision', 'MultiWaySelection', 'CallSite', 'Return', 'Throw'].includes(record.kind)
              ? [record.id]
              : [],
          ),
        );
        const routes = InlineBranches.project(scoped.value, {
          ...query,
          ownerId: row.ownerId,
          recordIds,
        });
        if (row.kind === 'MultiWaySelection') {
          expect(routes.map((links) => links[0]?.caseExpression)).toEqual([
            "'air'",
            "'express'",
            "'pickup'",
            undefined,
          ]);
          expect(routes[0]?.[0]?.target).toEqual(routes[1]?.[0]?.target);
          expect(routes[0]?.[1]?.kind).toBe('break');
          expect(routes[2]?.map((link) => link.kind)).toEqual(['case']);
          expect(routes[3]?.map((link) => link.kind)).toEqual(['default', 'normal']);
        } else
          expect(routes.map((links) => links[0]?.kind)).toEqual(
            full.incomplete ? [] : ['true', 'false'],
          );
        counts.push(full.paths.length);
      }
      expect(counts.sort()).toEqual([0, 2, 4]);
    } finally {
      await browser.close();
      await database.close();
    }
  },
);
it.skipIf(!process.env.NARYS_JENA_BIN || !process.env.NARYS_SIR_ONTOLOGY_DIR)(
  'preserves a loop update and a bypass in an admitted restricted read',
  async () => {
    const path = 'src/audit.ts';
    const bytes = Buffer.from(`export function approve(flags: boolean[]) {
      let seen = 0;
      for (const flag of flags) {
        if (!flag) continue;
        seen++;
      }
      if (seen > 0) return true;
      return false;
    }`);
    const files = new Map([[path, bytes]]);
    const primary = { repository: 'sample/audit', revision: 'a'.repeat(40) };
    const admitted = await ScopedStructureFixture.admitted(files, primary);
    const snapshot = admitted.serialize();
    const guard = snapshot.records.find(
      (r) => r.kind === 'GuardCondition' && r.guardExpression === 'seen > 0',
    );
    const target = snapshot.records.find((r) => r.kind === 'Decision' && r.guardId === guard?.id);
    if (!guard || !target) throw Error('Missing audit condition');
    const query = {
      targetId: target.id,
      snapshotId: snapshot.snapshotId,
      context: { kind: 'contextless' },
    } as const;
    const origins = new SirLocalOrigins(
      { primary, dependencies: [], source: { read: (_, file) => files.get(file) } },
      new TypeScriptLocalValues(),
    );
    const full = BranchNavigation.project(snapshot, query, origins);
    const changes = full.references?.[0]?.changes;
    expect(changes?.writes).toMatchObject([
      { kind: 'increment', line: 5, loopExit: { expression: 'flags', repeats: true } },
    ]);
    expect(changes?.unchanged?.length).toBeGreaterThan(0);
    expect(changes?.continued?.length).toBeGreaterThan(0);
    const database = await PostgresTestDatabase.create();
    const browser = PostgresDatabase.open(await database.scopedReaderConnection());
    try {
      await ScopedStructureFixture.publish(database.db, admitted);
      const store = new PostgresStructureReads(browser.db, new SirSnapshotSchema());
      await store.requireReadPrivileges();
      const seal = await store.resolve(
        ScopedStructureFixture.workspaceId,
        snapshot.snapshotId,
        ScopedStructureFixture.budget(),
      );
      if (seal.kind !== 'ready') throw Error(seal.reason);
      const read = () => {
        const budget = ScopedStructureFixture.budget();
        return store.read(seal.value, budget, (reader) =>
          BranchNavigation.read(reader, query, budget, origins),
        );
      };
      expect(await read()).toEqual({ kind: 'ready', value: full });
      files.clear();
      expect(await read()).toMatchObject({
        kind: 'ready',
        value: { references: [], paths: full.paths },
      });
    } finally {
      await browser.close();
      await database.close();
    }
  },
);
