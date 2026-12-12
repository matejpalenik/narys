import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { PoolClient } from 'pg';
import { SirProjection } from '@narys/projection/engine';
import { SirInspector, VerifiedStructureSelection } from '@narys/projection/inspector';
import { InMemoryStructureFacts } from '@narys/projection/in-memory-structure-facts';
import {
  StructureReadBudget,
  VerifiedStructureFacts,
} from '@narys/projection/structural-projection-read';
import { ProjectionWire } from '@narys/projection/wire';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import scopedPins from '@narys/projection/scoped-policy-pins.json';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { RetainedSourceEvidence } from '@narys/semantic-model/domain/retained-source-evidence';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import {
  PostgresDatabase,
  type PostgresCheckoutTiming,
} from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { PostgresSirRows } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-rows';
import { PostgresSirSealVerification } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-seal-verification';
import { LocalExtractionArtifacts } from '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts';
import { AssociationKinds, ExtensionFields, RecordKinds } from '@narys/semantic-model/vocabulary';
import { PinnedInventoryFiles } from '../../src/feature/architecture/infrastructure/analysis/pinned-inventory-files';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { ScopedStructureFixture } from '../support/scoped-structure-fixture';
import { TaskBoardPublicationFixture } from '../support/taskboard-publication-fixture';
import { HttpBrowserSourceFixture } from '../support/http-browser-source-fixture';
import { WorkHandoffFixture } from '../support/work-handoff-fixture';
import { StructuralKnowledge } from '../../../worker/src/feature/semantic-model/domain/structural-knowledge';

const { NARYS_JENA_BIN, NARYS_SIR_ONTOLOGY_DIR } = process.env;

interface ExplainNode {
  readonly 'Node Type': string;
  readonly 'Relation Name'?: string;
  readonly 'Index Name'?: string;
  readonly 'Actual Loops': number;
  readonly 'Actual Rows': number;
  readonly 'Rows Removed by Filter'?: number;
  readonly 'Rows Removed by Index Recheck'?: number;
  readonly 'Shared Hit Blocks': number;
  readonly 'Shared Read Blocks': number;
  readonly Plans?: readonly ExplainNode[];
}

class ExplainPlan {
  static nodes(root: ExplainNode): readonly ExplainNode[] {
    return [root, ...(root.Plans ?? []).flatMap((node) => this.nodes(node))];
  }
}

it('allows the restricted reader and rejects direct or inherited write privileges', async () => {
  const database = await PostgresTestDatabase.create();
  const reader = PostgresDatabase.open(await database.scopedReaderConnection());
  try {
    const schema = new SirSnapshotSchema();
    const owner = new PostgresStructureReads(database.db, schema);
    const restricted = new PostgresStructureReads(reader.db, schema);
    await expect(owner.requireReadPrivileges()).rejects.toThrow(/restricted PostgreSQL reader/);
    await expect(restricted.requireReadPrivileges()).resolves.toBeUndefined();
    await expect(
      reader.db.execute(sql`UPDATE sir_snapshot_payload_version SET version = 1`),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    await expect(
      reader.db.execute(sql`DELETE FROM sir_snapshot_verification`),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    await expect(reader.db.execute(sql`DELETE FROM sir_record`)).rejects.toMatchObject({
      cause: { code: '42501' },
    });
    await expect(
      reader.db.execute(sql`UPDATE sir_workspace_head SET activated_generation = 1`),
    ).rejects.toHaveProperty('cause.code', '42501');
    await expect(
      reader.db.execute(sql`UPDATE sir_worker_job SET failure = NULL`),
    ).rejects.toHaveProperty('cause.code', '42501');
    const { rows } = await reader.db.execute<{ readonly name: string }>(
      sql`SELECT current_user AS name`,
    );
    const [role] = rows;
    if (role === undefined) throw new Error('Missing fixture role.');
    const name = sql.identifier(role.name);
    const writer = sql.identifier(new URL(await database.scopedWriterConnection()).username);
    for (const [grant, revoke] of [
      [
        sql`GRANT INSERT ON sir_snapshot_verification TO ${name}`,
        sql`REVOKE INSERT ON sir_snapshot_verification FROM ${name}`,
      ],
      [
        sql`GRANT UPDATE (payload) ON sir_record TO ${name}`,
        sql`REVOKE UPDATE (payload) ON sir_record FROM ${name}`,
      ],
      [
        sql`GRANT UPDATE (active_snapshot_pk) ON sir_workspace_head TO ${name}`,
        sql`REVOKE UPDATE (active_snapshot_pk) ON sir_workspace_head FROM ${name}`,
      ],
      [
        sql`GRANT INSERT (attempt_generation) ON sir_worker_job TO ${name}`,
        sql`REVOKE INSERT (attempt_generation) ON sir_worker_job FROM ${name}`,
      ],
      [sql`GRANT ${writer} TO ${name}`, sql`REVOKE ${writer} FROM ${name}`],
    ] as const) {
      await database.db.execute(grant);
      await expect(restricted.requireReadPrivileges()).rejects.toThrow(
        /restricted PostgreSQL reader/,
      );
      await database.db.execute(revoke);
    }
    await expect(restricted.requireReadPrivileges()).resolves.toBeUndefined();
  } finally {
    await reader.close();
    await database.close();
  }
});

it('cancels outstanding scoped SQL and releases the checked-out connection', async () => {
  const database = await PostgresTestDatabase.create();
  const abort = new AbortController();
  try {
    const control = new StructureReadBudget(
      { statements: 16, rows: 1024, bytes: 4096, items: 1024, timeoutMs: 750 },
      abort.signal,
    );
    let activePid: number | undefined;
    const active = PostgresDatabase.boundedTransaction(database.db, control, async (tx) => {
      const { rows } = await tx.execute<{ readonly pid: number }>(
        sql`SELECT pg_backend_pid() AS pid`,
      );
      activePid = rows[0]?.pid;
      const timer = setTimeout(() => abort.abort(), 50);
      try {
        await tx.execute(sql`SELECT pg_sleep(30)`);
      } finally {
        clearTimeout(timer);
      }
    });
    await expect(active).rejects.toThrow();
    expect(abort.signal.aborted).toBe(true);
    expect(activePid).toBeTypeOf('number');
    await expect
      .poll(
        async () => {
          const { rows } = await database.db.execute(sql`
        SELECT pid FROM pg_stat_activity WHERE pid = ${activePid}`);
          return rows.length;
        },
        { timeout: 2000 },
      )
      .toBe(0);
    expect(database.db.$client.waitingCount).toBe(0);
  } finally {
    await database.close();
  }
});

it('releases a client acquired after the scoped checkout was cancelled', async () => {
  const database = await PostgresTestDatabase.create();
  const pool = database.db.$client;
  const held: PoolClient[] = [];
  const abort = new AbortController();
  try {
    for (let index = 0; index < (pool.options.max ?? 10); index++) held.push(await pool.connect());
    const operation = vi.fn(() => Promise.resolve());
    const checkout: PostgresCheckoutTiming = {};
    const read = PostgresDatabase.boundedTransaction(
      database.db,
      ScopedStructureFixture.budget(1024, abort.signal),
      operation,
      undefined,
      checkout,
    );
    expect(pool.waitingCount).toBe(1);
    abort.abort();
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(checkout.milliseconds).toBeGreaterThanOrEqual(0);
    held.pop()?.release();
    await expect.poll(() => pool.waitingCount).toBe(0);
    expect(operation).not.toHaveBeenCalled();
    expect(pool.idleCount).toBe(1);
  } finally {
    for (const client of held) client.release();
    await database.close();
  }
});

describe.skipIf(!NARYS_JENA_BIN || !NARYS_SIR_ONTOLOGY_DIR)(
  'PostgreSQL scoped module facts',
  () => {
    it('reads an admitted workflow and its pinned handoff through restricted PostgreSQL', async () => {
      const { workspaceId, origin } = ScopedStructureFixture;
      const path = WorkHandoffFixture.path;
      const bytes = Buffer.from(WorkHandoffFixture.source());
      const snapshot = await ScopedStructureFixture.admitted(
        new Map([[path, bytes]]),
        origin,
        (structure) =>
          WorkHandoffFixture.bind({
            origin,
            structure: structure.candidate(),
            bytes,
            findings: WorkHandoffFixture.findings(),
            background: true,
            startedAt: '2026-12-05T00:00:00.000Z',
          }).draft,
      );
      const canonical = snapshot.serialize();
      const workflow = canonical.records.find(
        ({ kind }) => kind === RecordKinds.WorkflowDefinition,
      );
      const handoff = canonical.records.find(
        ({ kind }) => kind === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff,
      );
      const span = handoff?.evidenceIds[0];
      if (workflow === undefined || handoff === undefined || span === undefined)
        throw new Error('Missing Jena-admitted workflow evidence.');
      const database = await PostgresTestDatabase.create();
      const browser = PostgresDatabase.open(await database.scopedReaderConnection());
      try {
        await ScopedStructureFixture.publish(database.db, snapshot);
        const store = new PostgresStructureReads(browser.db, new SirSnapshotSchema());
        const control = ScopedStructureFixture.budget();
        const wire = new ScopedProjectionWire();
        const request = wire.request({
          schemaVersion: scopedPins.version,
          scope: {
            snapshotId: canonical.snapshotId,
            anchor: { kind: 'record', recordId: workflow.id },
            lens: 'workflow',
            perspective: 'workflow',
            context: { kind: 'contextless' },
            route: [],
            policyVersion: scopedPins.version,
            policyDigest: scopedPins.policyDigest,
          },
          detail: 'overview',
          mode: 'architecture',
          expandedNodeIds: [],
          budget: { maxPrimary: 12, maxNodes: 24, maxEdges: 48 },
        });
        const target = await store.resolve(workspaceId, canonical.snapshotId, control);
        if (target.kind !== 'ready') throw new Error(target.reason);
        const result = await store.read(target.value, control, async (reader) => {
          const facts = await VerifiedStructureFacts.collect(reader, request, control);
          if (facts.kind !== 'ready') throw new Error(facts.reason);
          const shown = wire.scene(
            SirProjection.forScopedRequest(facts.value, request, 'admitted').scene(request),
          );
          expect(shown).toEqual(
            wire.scene(
              SirProjection.forScopedRequest(canonical, request, 'admitted').scene(request),
            ),
          );
          if (shown.kind !== 'graph') throw new Error('Missing scoped workflow graph.');
          const edge = shown.edges.find(
            (candidate) => candidate.kind === 'relation' && candidate.family === 'communication',
          );
          if (edge === undefined) throw new Error('Missing admitted handoff.');
          const inspect = {
            schemaVersion: shown.schemaVersion,
            snapshotId: canonical.snapshotId,
            sceneId: shown.sceneId,
            section: 'source' as const,
            selection: { kind: 'edge' as const, id: edge.id },
            citation: { kind: 'record' as const, recordId: handoff.id },
            evidenceId: span,
          };
          const evidence = await VerifiedStructureSelection.collect(
            reader,
            facts.value,
            shown,
            inspect,
            control,
          );
          if (evidence.kind !== 'ready') throw new Error(evidence.reason);
          const pinned = new PinnedEvidence(EvidenceRevisions.create(origin, []), {
            read: () => bytes,
          });
          expect(SirInspector.forStructure(evidence.value, pinned).inspect(inspect)).toMatchObject({
            section: 'source',
            data: { status: 'verified', location: { path } },
          });
          return { kind: 'ready' as const, value: true };
        });
        expect(result).toEqual({ kind: 'ready', value: true });
      } finally {
        await browser.close();
        await database.close();
      }
    }, 60_000);

    it('opens and inspects a verified workspace inventory without restoring the whole snapshot', async () => {
      const { workspaceId, origin, path } = ScopedStructureFixture;
      const bytes = Buffer.from(
        'export function entry() { return 73; }\nexport function next() { return 74; }',
      );
      const snapshot = await ScopedStructureFixture.admitted(
        new Map([
          [path, bytes],
          [
            'missing-from-inventory.ts',
            Buffer.from('export interface Excluded { exact: boolean }'),
          ],
        ]),
      );
      const directory = await mkdtemp(join(tmpdir(), 'narys-inventory-projection-'));
      const database = await PostgresTestDatabase.create();
      const browser = PostgresDatabase.open(await database.scopedReaderConnection());
      try {
        await ScopedStructureFixture.publish(database.db, snapshot);
        const artifacts = new LocalExtractionArtifacts(directory);
        const inventoryOrigin = {
          workspaceId,
          repositoryId: origin.repository,
          commit: origin.revision,
        };
        const digest = await artifacts.write(
          CanonicalIdentity.jsonBytes({
            pathEncoding: 1,
            runId: 'offline-inventory',
            ...inventoryOrigin,
            entries: [{ path, mode: '100644', objectId: 'a'.repeat(40) }],
          }),
        );
        await artifacts.pinInventory(inventoryOrigin, digest);
        const inventory = new PinnedInventoryFiles(
          artifacts,
          ScopedStructureFixture.paging.cursorSecret,
        );
        const restore = vi.fn(() => {
          throw new Error('The scoped inventory restored the whole snapshot.');
        });
        const reads = new SirWorkspaceReads(
          new ProjectionWire(),
          { find: restore, active: restore, rememberScene: vi.fn(), sceneRequest: vi.fn() },
          ScopedStructureFixture.paging.cursorSecret,
          (_access, _revision, control) => inventory.projectionInventory(inventoryOrigin, control),
          new PostgresStructureReads(browser.db, new SirSnapshotSchema()),
        );
        const grant = {
          workspaceId,
          repositoryId: origin.repository,
          sessionId: 'inventory-session',
          userId: 'scoped-test-user',
          role: 'viewer' as const,
          bootstrapMaintainer: false,
          repositoryVerifiedAt: 0,
          sessionExpiresAt: Number.MAX_SAFE_INTEGER,
        };
        const wire = new ScopedProjectionWire();
        const currentAccess = () => ({
          control: ScopedStructureFixture.budget(),
          authorize: () => Promise.resolve(Date.now() + 60_000),
          now: Date.now,
        });
        const response = await reads.initial(grant, undefined, undefined, {
          wire,
          access: currentAccess(),
        });
        if (response?.kind !== 'exact' || response.view.kind !== 'member-list')
          throw new Error('Missing exact inventory membership.');
        const { view } = response;
        const [entry] = view.page.entries;
        expect(view.request.scope.anchor).toEqual({ kind: 'workspace-index', inventoryId: digest });
        expect(view.page.totalKnown).toBe(1);
        expect(entry?.label).toBe(path);
        expect(view.destinations).toHaveLength(1);
        const record = snapshot.serialize().records.find(({ id }) => id === entry?.recordId);
        const evidenceId = record?.evidenceIds[0];
        if (record === undefined || evidenceId === undefined)
          throw new Error('Missing pinned module evidence.');
        await expect(
          reads.inspectScoped(
            grant,
            wire.inspectorRequest({
              schemaVersion: view.schemaVersion,
              snapshotId: view.request.scope.snapshotId,
              sceneId: view.sceneId,
              resultHandle: response.resultHandle,
              selection: { kind: 'member', id: record.id },
              section: 'source',
              citation: { kind: 'record', recordId: record.id },
              evidenceId,
            }),
            wire,
            () => Promise.resolve(bytes),
            currentAccess(),
          ),
        ).resolves.toMatchObject({ section: 'source', data: { status: 'verified' } });
        const stale = wire.request({
          ...view.request,
          scope: {
            ...view.request.scope,
            anchor: { kind: 'workspace-index', inventoryId: '0'.repeat(64) },
          },
        });
        await expect(
          reads.projectScoped(grant, stale, wire, currentAccess()),
        ).resolves.toBeUndefined();
        const tiny = new StructureReadBudget({
          statements: 10,
          rows: 10,
          bytes: 16,
          items: 20,
          timeoutMs: 2000,
        });
        await expect(inventory.projectionInventory(inventoryOrigin, tiny)).rejects.toHaveProperty(
          'reason',
          'reader-limit',
        );
        expect(restore).not.toHaveBeenCalled();
      } finally {
        await browser.close();
        await database.close();
        await rm(directory, { recursive: true, force: true });
      }
    }, 60_000);

    it('opens the active content through the scoped reader without restoring the whole snapshot', async () => {
      const source = Buffer.from('export function entry() { return 73; }\n');
      const snapshot = await ScopedStructureFixture.admitted(
        new Map([[ScopedStructureFixture.path, source]]),
      );
      const { snapshotId } = snapshot.serialize();
      const database = await PostgresTestDatabase.create();
      const browser = PostgresDatabase.open(await database.scopedReaderConnection());
      try {
        await ScopedStructureFixture.publish(database.db, snapshot);
        const restore = vi.fn(() => {
          throw new Error('The scoped initial scene restored the whole snapshot.');
        });
        const store = new PostgresStructureReads(browser.db, new SirSnapshotSchema());
        const reads = new SirWorkspaceReads(
          new ProjectionWire(),
          { find: restore, active: restore, rememberScene: vi.fn(), sceneRequest: vi.fn() },
          ScopedStructureFixture.paging.cursorSecret,
          undefined,
          store,
        );
        const wire = new ScopedProjectionWire();
        const grant = {
          workspaceId: ScopedStructureFixture.workspaceId,
          repositoryId: ScopedStructureFixture.origin.repository,
          sessionId: 'initial-scoped-session',
          userId: 'scoped-test-user',
          role: 'viewer' as const,
          bootstrapMaintainer: false,
          repositoryVerifiedAt: 0,
          sessionExpiresAt: Number.MAX_SAFE_INTEGER,
        };
        const initial = () =>
          reads.initial(grant, undefined, undefined, {
            wire,
            access: {
              control: ScopedStructureFixture.budget(),
              authorize: () => Promise.resolve(Date.now() + 60_000),
              now: Date.now,
            },
          });
        const output = await initial();
        expect(output).toMatchObject({
          kind: 'exact',
          schemaVersion: scopedPins.version,
          view: { request: { scope: { snapshotId, lens: 'behaviour' } } },
        });
        await database.db.execute(
          sql`DELETE FROM sir_snapshot_verification WHERE snapshot_id = ${snapshotId}`,
        );
        await expect(initial()).resolves.toBeUndefined();
        expect(restore).not.toHaveBeenCalled();
      } finally {
        await browser.close();
        await database.close();
      }
    }, 60_000);

    it('serves the retained checked excerpt and detects changed bytes without fetching the file', async () => {
      const source = Buffer.from('export function entry() { return "Řeka"; }\n');
      const path = ScopedStructureFixture.path;
      const snapshot = await ScopedStructureFixture.admitted(new Map([[path, source]]));
      const retained = RetainedSourceEvidence.capture(snapshot.serialize(), { read: () => source });
      const database = await PostgresTestDatabase.create();
      const reader = PostgresDatabase.open(await database.scopedReaderConnection());
      try {
        await ScopedStructureFixture.publish(database.db, snapshot, retained);
        const store = new PostgresStructureReads(reader.db, new SirSnapshotSchema());
        const reads = new SirWorkspaceReads(
          new ProjectionWire(),
          {
            find: vi.fn(),
            rememberScene: vi.fn(),
            sceneRequest: vi.fn(),
          },
          ScopedStructureFixture.paging.cursorSecret,
          undefined,
          store,
        );
        const grant = {
          workspaceId: ScopedStructureFixture.workspaceId,
          repositoryId: ScopedStructureFixture.origin.repository,
          sessionId: 'retained-source-session',
          userId: 'scoped-test-user',
          role: 'viewer' as const,
          bootstrapMaintainer: false,
          repositoryVerifiedAt: 0,
          sessionExpiresAt: Number.MAX_SAFE_INTEGER,
        };
        const access = () => ({
          control: ScopedStructureFixture.budget(),
          authorize: () => Promise.resolve(Date.now() + 60_000),
          now: Date.now,
        });
        const wire = new ScopedProjectionWire();
        const legacy = ScopedStructureFixture.request(snapshot, 'architecture');
        const request = wire.request({
          ...legacy,
          schemaVersion: scopedPins.version,
          scope: {
            ...legacy.scope,
            policyVersion: scopedPins.version,
            policyDigest: scopedPins.policyDigest,
          },
        });
        const output = await reads.projectScoped(grant, request, wire, access());
        if (output?.kind !== 'exact' || output.view.kind !== 'graph')
          throw new Error('Missing admitted source graph.');
        const callable = output.view.nodes.find(
          (node) => node.identity === 'primary' && node.recordKind === RecordKinds.Callable,
        );
        if (callable?.identity !== 'primary') throw new Error('Missing fixture callable.');
        const subject = snapshot.record(CanonicalIdentity.decodeRecordId(callable.primaryId));
        const evidenceId = subject?.evidenceIds[0];
        if (evidenceId === undefined) throw new Error('Missing retained citation.');
        const remote = vi.fn(() => Promise.resolve(undefined));
        const inspect = () =>
          reads.inspectScoped(
            grant,
            wire.inspectorRequest({
              schemaVersion: output.schemaVersion,
              snapshotId: request.scope.snapshotId,
              sceneId: output.view.sceneId,
              resultHandle: output.resultHandle,
              selection: { kind: 'node', id: callable.id },
              citation: { kind: 'record', recordId: callable.primaryId },
              section: 'source',
              evidenceId,
            }),
            wire,
            remote,
            access(),
          );
        const excerpt = await inspect();
        if (excerpt?.section !== 'source' || excerpt.data.status !== 'verified')
          throw new Error('Expected retained source evidence.');
        expect(excerpt.data.excerpt).toContain('return "Řeka"');
        expect(remote).not.toHaveBeenCalled();
        await expect(
          database.db.execute(sql`
          UPDATE sir_retained_excerpt SET bytes = decode('ff', 'hex') WHERE span_id = ${evidenceId}
        `),
        ).rejects.toHaveProperty('cause.message', 'sealed snapshot payload is immutable');
        await database.db.transaction(async (tx) => {
          await tx.execute(
            sql`ALTER TABLE sir_retained_excerpt DISABLE TRIGGER sir_retained_excerpt_sealed_payload`,
          );
          await tx.execute(
            sql`UPDATE sir_retained_excerpt SET bytes = decode('ff', 'hex') WHERE span_id = ${evidenceId}`,
          );
          await tx.execute(
            sql`ALTER TABLE sir_retained_excerpt ENABLE TRIGGER sir_retained_excerpt_sealed_payload`,
          );
        });
        expect(await inspect()).toMatchObject({
          section: 'source',
          data: { status: 'integrity-failure' },
        });
        expect(remote).not.toHaveBeenCalled();
      } finally {
        await reader.close();
        await database.close();
      }
    }, 60_000);

    it('replays the exact routed receiver and re-export through indexed canonical lookups', async () => {
      const { sources, page, panel, route } = HttpBrowserSourceFixture;
      const files = new Map(
        Object.entries({
          ...sources,
          [page]: sources[page].replace('../panel.js', '../barrel.js'),
          'src/barrel.ts': 'export { Panel } from "./panel.js";',
        }).map(([path, text]) => [path, Buffer.from(text)]),
      );
      const snapshot = await ScopedStructureFixture.admitted(files);
      const canonical = snapshot.serialize();
      const sending = canonical.records.find(
        (row) => row.kind === RecordKinds.Callable && row.callableName === 'send',
      );
      const receiving = canonical.records.find(
        (row) =>
          row.kind === RecordKinds.Operation &&
          row.extensions?.[ExtensionFields.Backend.HttpMethod]?.[0] === 'POST',
      );
      const pageModule = canonical.records.find(
        (row) => row.kind === RecordKinds.SourceModule && row.descriptiveName === page,
      );
      const targetModule = canonical.records.find(
        (row) => row.kind === RecordKinds.SourceModule && row.descriptiveName === panel,
      );
      if (!sending || !receiving || !pageModule || !targetModule)
        throw new Error('Missing established receiver or module in the admitted source.');
      const database = await PostgresTestDatabase.create();
      const reader = PostgresDatabase.open(await database.scopedReaderConnection());
      try {
        await ScopedStructureFixture.publish(database.db, snapshot);
        const store = new PostgresStructureReads(reader.db, new SirSnapshotSchema());
        const wire = new ScopedProjectionWire();
        const read = async (
          id: string,
          family: 'request' | 'module-reference',
          expected: string,
        ) => {
          const control = ScopedStructureFixture.budget();
          const request = wire.request({
            schemaVersion: scopedPins.version,
            scope: {
              snapshotId: canonical.snapshotId,
              anchor: { kind: 'record', recordId: id },
              lens: 'structure',
              perspective: 'implementation',
              context: { kind: 'contextless' },
              route: [],
              policyVersion: scopedPins.version,
              policyDigest: scopedPins.policyDigest,
            },
            detail: 'overview',
            mode: 'architecture',
            expandedNodeIds: [],
            budget: { maxPrimary: 24, maxNodes: 48, maxEdges: 96 },
          });
          const target = await store.resolve(
            ScopedStructureFixture.workspaceId,
            canonical.snapshotId,
            control,
          );
          if (target.kind !== 'ready') throw new Error(target.reason);
          return await store.read(target.value, control, async (facts) => {
            const projection = await VerifiedStructureFacts.collect(facts, request, control);
            if (projection.kind !== 'ready') throw new Error(projection.reason);
            const view = wire.scene(
              SirProjection.forScopedRequest(projection.value, request, 'admitted').scene(request),
            );
            expect(view).toEqual(
              SirProjection.forScopedRequest(canonical, request, 'admitted').scene(request),
            );
            if (view.kind !== 'graph') throw new Error('Expected the exact architecture view.');
            const edge = view.edges.find(
              (candidate) =>
                candidate.kind === 'relation' &&
                candidate.family === family &&
                candidate.contributions.some(({ targetId }) => targetId === expected),
            );
            if (edge === undefined) throw new Error('Missing witnessed relationship.');
            if (family === 'request') {
              const request = {
                schemaVersion: view.schemaVersion,
                section: 'source' as const,
                snapshotId: canonical.snapshotId,
                sceneId: view.sceneId,
                selection: { kind: 'edge' as const, id: edge.id },
                citation: { kind: 'record' as const, recordId: receiving.id },
                evidenceId: receiving.evidenceIds[0] ?? '',
              };
              const selected = await VerifiedStructureSelection.collect(
                facts,
                projection.value,
                view,
                request,
                control,
              );
              if (selected.kind !== 'ready') throw new Error(selected.reason);
              const evidence = new PinnedEvidence(
                EvidenceRevisions.create(ScopedStructureFixture.origin, []),
                { read: (_origin, path) => files.get(path) },
              );
              expect(
                SirInspector.forStructure(selected.value, evidence).inspect(request),
              ).toMatchObject({
                data: { status: 'verified', excerpt: 'POST', location: { path: route } },
              });
            }
            return { kind: 'ready' as const, value: control.metrics() };
          });
        };
        const http = await read(sending.id, 'request', receiving.id);
        const reExport = await read(pageModule.id, 'module-reference', targetModule.id);
        expect(http.kind).toBe('ready');
        expect(reExport.kind).toBe('ready');
      } finally {
        await reader.close();
        await database.close();
      }
    }, 60_000);

    it('keeps a call linked to its caller when the sealed source lacks executable placement', async () => {
      const { path, origin, workspaceId, paging } = ScopedStructureFixture;
      const files = new Map([
        [path, Buffer.from('export function entry() { return external(); }')],
      ]);
      const snapshot = await ScopedStructureFixture.admitted(files, origin, (draft) => {
        const { records, associations, provenance } = draft.candidate();
        const call = records.find((row) => row.kind === RecordKinds.CallSite);
        const run = provenance.runs[0];
        if (call?.kind !== RecordKinds.CallSite || call.callerId === undefined || run === undefined)
          throw new Error('Missing source-established partial call.');

        const knowledge = new StructuralKnowledge(origin, {
          ...run,
          producer: 'partial-call-fixture',
        });
        for (const record of records) {
          if (
            record.kind === RecordKinds.SourceSpan ||
            record.kind === RecordKinds.SourceModule ||
            record.id === call.callerId ||
            record.id === call.targetReferenceId
          )
            knowledge.establish(record);
        }
        for (const association of associations) {
          if (
            association.kind === AssociationKinds.Declares &&
            association.targetId === call.callerId
          )
            knowledge.associate(association);
        }
        knowledge.establish({
          id: call.id,
          kind: RecordKinds.CallSite,
          identity: call.identity,
          evidenceIds: call.evidenceIds,
          callerId: call.callerId,
          targetReferenceId: call.targetReferenceId,
          applicableBindingIds: [],
        });
        knowledge.discloseCoverageGap(
          call.callerId,
          'behavior',
          'Executable placement unavailable.',
          call.evidenceIds,
        );
        return knowledge.assemble();
      });
      const canonical = snapshot.serialize();
      const call = canonical.records.find((row) => row.kind === RecordKinds.CallSite);
      if (call?.kind !== RecordKinds.CallSite) throw new Error('Missing the sealed partial call.');
      expect(call.ownerId).toBeUndefined();

      const database = await PostgresTestDatabase.create();
      const reader = PostgresDatabase.open(await database.scopedReaderConnection());
      try {
        await ScopedStructureFixture.publish(database.db, snapshot);
        const reads = new PostgresStructureReads(reader.db, new SirSnapshotSchema());
        const control = ScopedStructureFixture.budget();
        const target = await reads.resolve(workspaceId, canonical.snapshotId, control);
        if (target.kind !== 'ready') throw new Error(target.reason);
        const wire = new ScopedProjectionWire();
        const legacy = ScopedStructureFixture.request(snapshot, 'architecture');
        const request = wire.request({
          ...legacy,
          schemaVersion: scopedPins.version,
          scope: {
            ...legacy.scope,
            policyVersion: scopedPins.version,
            policyDigest: scopedPins.policyDigest,
          },
        });
        const result = await reads.read(target.value, control, async (facts) =>
          VerifiedStructureFacts.collect(facts, request, control),
        );
        if (result.kind !== 'ready') throw new Error(result.reason);
        const fixtureControl = ScopedStructureFixture.budget();
        const fixture = await VerifiedStructureFacts.collect(
          new InMemoryStructureFacts(canonical, fixtureControl),
          request,
          fixtureControl,
        );
        if (fixture.kind !== 'ready') throw new Error(fixture.reason);
        const project = (input: typeof canonical | VerifiedStructureFacts) =>
          wire.scene(
            SirProjection.forScopedRequest(input, request, 'admitted', paging).scene(request),
          );
        const view = project(result.value);
        expect(view).toEqual(project(canonical));
        expect(view).toEqual(project(fixture.value));
        expect(view.disclosures).toContainEqual({
          reason: 'unresolved-target',
          related: { kind: 'inline', ids: [call.id] },
        });
      } finally {
        await reader.close();
        await database.close();
      }
    }, 60_000);

    it('pages all grouped call sites and binds an off-preview source selection to the exact edge', async () => {
      const source = Buffer.from(
        `function target(index: number) { return index; }\nexport function batch() {\n${Array.from(
          { length: 20 },
          (_, index) => `target(${index});`,
        ).join('\n')}\n}`,
      );
      const snapshot = await ScopedStructureFixture.admitted(
        new Map([[ScopedStructureFixture.path, source]]),
      );
      const database = await PostgresTestDatabase.create();
      const reader = PostgresDatabase.open(await database.scopedReaderConnection());
      try {
        await ScopedStructureFixture.publish(database.db, snapshot);
        const store = new PostgresStructureReads(reader.db, new SirSnapshotSchema());
        const reads = new SirWorkspaceReads(
          new ProjectionWire(),
          {
            find: () => {
              throw new Error('Canonical payload requested outside the verified reader.');
            },
            rememberScene: () => undefined,
            sceneRequest: () => undefined,
          },
          ScopedStructureFixture.paging.cursorSecret,
          undefined,
          store,
        );
        const grant = {
          workspaceId: ScopedStructureFixture.workspaceId,
          repositoryId: ScopedStructureFixture.origin.repository,
          sessionId: 'scoped-test-session',
          userId: 'scoped-test-user',
          role: 'viewer' as const,
          bootstrapMaintainer: false,
          repositoryVerifiedAt: 0,
          sessionExpiresAt: Number.MAX_SAFE_INTEGER,
        };
        let revoked = false;
        const access = () => ({
          control: ScopedStructureFixture.budget(),
          authorize: () => Promise.resolve(revoked ? undefined : Date.now() + 60_000),
          now: Date.now,
        });
        const wire = new ScopedProjectionWire();
        const legacy = ScopedStructureFixture.request(snapshot, 'architecture');
        const request = wire.request({
          ...legacy,
          schemaVersion: scopedPins.version,
          scope: {
            ...legacy.scope,
            policyVersion: scopedPins.version,
            policyDigest: scopedPins.policyDigest,
          },
        });
        const shown = await reads.projectScoped(grant, request, wire, access());
        if (shown?.kind !== 'exact' || shown.view.kind !== 'graph')
          throw new Error('Missing issued graph.');
        const edge = shown.view.edges.find(
          (candidate) => candidate.kind === 'relation' && candidate.family === 'invocation',
        );
        if (edge?.kind !== 'relation') throw new Error('Missing aggregated call sites.');
        expect(edge.contributions).toHaveLength(8);
        const binding = {
          schemaVersion: request.schemaVersion,
          snapshotId: request.scope.snapshotId,
          sceneId: shown.view.sceneId,
          selection: { kind: 'edge', id: edge.id } as const,
          resultHandle: shown.resultHandle,
        };
        const read = vi.fn(() => Promise.resolve(source));
        const pageRequest = {
          ...binding,
          section: 'contributions' as const,
          page: { offset: 8, limit: 6 },
        };
        const page = await reads.inspectScoped(
          grant,
          wire.inspectorRequest(pageRequest),
          wire,
          read,
          access(),
        );
        if (page?.section !== 'contributions') throw new Error('Missing contribution page.');
        expect(page.page).toMatchObject({ totalKnown: 20, offset: 8, nextOffset: 14 });
        expect(page.page.entries).toHaveLength(6);
        expect(read).not.toHaveBeenCalled();
        const selected = page.page.entries[0];
        if (selected === undefined) throw new Error('Missing off-preview contribution.');
        expect(edge.contributions.map(({ sourceId }) => sourceId)).not.toContain(
          selected.contribution.sourceId,
        );
        const call = snapshot
          .serialize()
          .records.find(({ id }) => id === selected.contribution.sourceId);
        const evidenceId = call?.evidenceIds[0];
        if (evidenceId === undefined) throw new Error('Missing the source witness.');
        const inspect = {
          ...binding,
          section: 'source' as const,
          contributionId: selected.id,
          citation: { kind: 'record', recordId: selected.contribution.sourceId } as const,
          evidenceId,
        };
        const excerpt = await reads.inspectScoped(
          grant,
          wire.inspectorRequest(inspect),
          wire,
          read,
          access(),
        );
        expect(excerpt).toMatchObject({
          section: 'source',
          contributionId: selected.id,
          resultId: shown.resultId,
          data: { status: 'verified' },
        });
        if (excerpt?.section !== 'source' || excerpt.data.status !== 'verified')
          throw new Error('Expected exact off-preview source evidence.');
        expect(excerpt.data.excerpt).toMatch(/^target\(\d+\)$/u);
        await expect(
          reads.inspectScoped(
            grant,
            {
              ...inspect,
              contributionId: 'contribution:' + '0'.repeat(64),
            },
            wire,
            read,
            access(),
          ),
        ).rejects.toThrow(/unavailable/);
        revoked = true;
        await expect(
          reads.inspectScoped(grant, pageRequest, wire, read, access()),
        ).resolves.toBeUndefined();
      } finally {
        await reader.close();
        await database.close();
      }
    });

    it('continues a proved membership prefix without issuing exact accounting or inspector access', async () => {
      const source = Buffer.from(
        Array.from({ length: 96 }, (_, index) => `export interface Entry${index} {}`).join('\n'),
      );
      const snapshot = await ScopedStructureFixture.admitted(
        new Map([[ScopedStructureFixture.path, source]]),
      );
      const database = await PostgresTestDatabase.create();
      const reader = PostgresDatabase.open(await database.scopedReaderConnection());
      try {
        await ScopedStructureFixture.publish(database.db, snapshot);
        const store = new PostgresStructureReads(reader.db, new SirSnapshotSchema());
        const reads = new SirWorkspaceReads(
          new ProjectionWire(),
          {
            find: () => {
              throw new Error('Canonical payload requested outside the verified reader.');
            },
            rememberScene: () => undefined,
            sceneRequest: () => undefined,
          },
          ScopedStructureFixture.paging.cursorSecret,
          undefined,
          store,
        );
        const grant = {
          workspaceId: ScopedStructureFixture.workspaceId,
          repositoryId: ScopedStructureFixture.origin.repository,
          sessionId: 'scoped-test-session',
          userId: 'scoped-test-user',
          role: 'viewer' as const,
          bootstrapMaintainer: false,
          repositoryVerifiedAt: 0,
          sessionExpiresAt: Number.MAX_SAFE_INTEGER,
        };
        let now = Date.now();
        const access = (rows = 3200) => ({
          control: ScopedStructureFixture.budget(rows),
          authorize: () => Promise.resolve(now + 60_000),
          now: () => now,
        });
        const wire = new ScopedProjectionWire();
        const legacy = ScopedStructureFixture.request(snapshot, 'membership');
        const request = wire.request({
          ...legacy,
          schemaVersion: scopedPins.version,
          scope: {
            ...legacy.scope,
            policyVersion: scopedPins.version,
            policyDigest: scopedPins.policyDigest,
          },
        });
        const exact = await reads.projectScoped(grant, request, wire, access(24_000));
        if (exact?.kind !== 'exact' || exact.view.kind !== 'member-list')
          throw new Error('Missing exact membership with the larger work allowance.');
        const limited = await reads.projectScoped(grant, request, wire, access());
        if (limited?.kind !== 'limited' || limited.continuation === undefined)
          throw new Error('Missing certified work-limited membership.');
        expect(limited).toMatchObject({
          scopeId: exact.scopeId,
          extent: 'unmeasured',
          reason: 'reader-limit',
        });
        expect(limited.entries).toHaveLength(24);
        expect(limited).not.toHaveProperty('flowInventory');
        expect(limited).not.toHaveProperty('scopeMembers');
        expect(limited).not.toHaveProperty('totalKnown');
        const record = limited.entries[0];
        if (record === undefined) throw new Error('The prefix did not contain a selected member.');
        await expect(
          reads.inspectScoped(
            grant,
            {
              schemaVersion: request.schemaVersion,
              sceneId: exact.view.sceneId,
              snapshotId: request.scope.snapshotId,
              resultHandle: limited.resultHandle,
              selection: { kind: 'member', id: record.recordId },
              section: 'overview',
            },
            wire,
            () => {
              throw new Error('Limited membership must withhold inspection.');
            },
            access(),
          ),
        ).resolves.toBeUndefined();
        await expect(
          reads.projectScoped(
            grant,
            {
              ...request,
              budget: { ...request.budget, maxEdges: request.budget.maxEdges + 1 },
              continuation: limited.continuation,
            },
            wire,
            access(),
          ),
        ).resolves.toBeUndefined();

        const ids = limited.entries.map(({ recordId }) => recordId);
        let continuation: string | undefined = limited.continuation;
        for (let page = 1; page <= 3; page++) {
          if (continuation === undefined)
            throw new Error('The prefix stopped before the next page.');
          const next = await reads.projectScoped(
            grant,
            { ...request, continuation },
            wire,
            access(),
          );
          if (next?.kind !== 'limited')
            throw new Error('A continued prefix changed its completeness.');
          expect(next.scopeId).toBe(limited.scopeId);
          ids.push(...next.entries.map(({ recordId }) => recordId));
          continuation = next.continuation;
        }
        expect(continuation).toBeUndefined();
        expect(ids).toEqual(exact.view.page.entries.map(({ recordId }) => recordId));
        now = limited.expiresAt;
        await expect(
          reads.projectScoped(
            grant,
            { ...request, continuation: limited.continuation },
            wire,
            access(),
          ),
        ).resolves.toBeUndefined();
      } finally {
        await reader.close();
        await database.close();
      }
    });

    it('reproduces a bounded executable cut under the restricted reader', async () => {
      const files = new Map(
        TaskBoardPublicationFixture.files().map(({ path, bytes }) => [path, bytes]),
      );
      const snapshot = await ScopedStructureFixture.admitted(files);
      const canonical = snapshot.serialize();
      const callables = canonical.records.filter(
        (record) => record.kind === RecordKinds.Callable && record.callableName === 'execute',
      );
      const callable = callables[0];
      if (callable === undefined || callables.length !== 1)
        throw new Error('Missing unique TaskBoard service callable.');
      const wire = new ScopedProjectionWire();
      const request = wire.request({
        schemaVersion: scopedPins.version,
        scope: {
          snapshotId: canonical.snapshotId,
          anchor: { kind: 'record', recordId: callable.id },
          lens: 'body',
          perspective: 'behaviour',
          context: { kind: 'contextless' },
          route: [],
          policyVersion: scopedPins.version,
          policyDigest: scopedPins.policyDigest,
        },
        detail: 'implementation',
        mode: 'control-flow',
        expandedNodeIds: [],
        budget: { maxPrimary: 120, maxNodes: 240, maxEdges: 360 },
      });
      const database = await PostgresTestDatabase.create();
      const reader = PostgresDatabase.open(await database.scopedReaderConnection());
      try {
        await ScopedStructureFixture.publish(database.db, snapshot);
        const store = new PostgresStructureReads(reader.db, new SirSnapshotSchema());
        const control = ScopedStructureFixture.budget();
        const target = await store.resolve(
          ScopedStructureFixture.workspaceId,
          canonical.snapshotId,
          control,
        );
        if (target.kind !== 'ready') throw new Error(target.reason);
        const facts = await store.read(target.value, control, async (facts) =>
          VerifiedStructureFacts.collect(facts, request, control),
        );
        if (facts.kind !== 'ready') throw new Error(facts.reason);
        const view = wire.scene(
          SirProjection.forScopedRequest(facts.value, request, 'admitted').scene(request),
        );
        expect(view).toEqual(
          SirProjection.forScopedRequest(canonical, request, 'admitted').scene(request),
        );
        if (view.kind !== 'graph') throw new Error('Expected the exact executable graph.');
        const flow = view.edges.flatMap((edge) => (edge.kind === 'control-flow' ? [edge] : []));
        expect(flow).toHaveLength(89);
        expect(flow.map(({ qualifier }) => qualifier.transitionKind)).toEqual(
          expect.arrayContaining(['continue', 'iteration-exhausted', 'case']),
        );
        expect(flow.length * 2).toBe(view.ports.length);
        expect(view.flowInventory?.omitted).toMatchObject({ kind: 'inline', ids: [] });
      } finally {
        await reader.close();
        await database.close();
      }
    });

    // Snapshot admission and publication are fixture setup. The scoped read has its own budget.
    it('keeps canonical reads scoped as unrelated records and associations grow', async () => {
      const local = Buffer.from(
        'export interface Witness {}\nexport function calculate() { return 1 }',
      );
      const files = new Map([[ScopedStructureFixture.path, local]]);
      const small = await ScopedStructureFixture.admitted(files);
      files.set(
        'unrelated.ts',
        Buffer.from(
          Array.from({ length: 720 }, (_, index) => `export interface Other${index} {}`).join('\n'),
        ),
      );
      const large = await ScopedStructureFixture.admitted(files);
      const database = await PostgresTestDatabase.create();
      try {
        const store = await ScopedStructureFixture.publish(database.db, small);
        await store.retain(ScopedStructureFixture.workspaceId, large);
        await database.db.execute(sql`ANALYZE`);
        const scoped = new PostgresStructureReads(database.db, new SirSnapshotSchema());
        const read = async (input: typeof small) => {
          const request = ScopedStructureFixture.request(input, 'architecture');
          const control = ScopedStructureFixture.budget();
          const target = await scoped.resolve(
            ScopedStructureFixture.workspaceId,
            input.serialize().snapshotId,
            control,
          );
          if (target.kind !== 'ready') throw new Error(target.reason);
          const result = await scoped.read(target.value, control, async (facts) =>
            VerifiedStructureFacts.collect(facts, request, control),
          );
          if (result.kind !== 'ready') throw new Error(result.reason);
          return { result, counters: control.metrics() };
        };
        const queries = vi.spyOn(PostgresQuery, 'rows');
        try {
          const baseline = await read(small);
          queries.mockClear();
          const expanded = await read(large);
          const smallFacts = baseline.result.value.facts;
          const largeFacts = expanded.result.value.facts;
          const localFacts = ({
            records,
            associations,
            coverage,
            provenance,
          }: typeof smallFacts) => ({
            records,
            associations,
            coverage,
            assertions: [...provenance.facts, ...provenance.associations].map(
              ({ supports, ...fact }) => ({
                ...fact,
                supports: supports.map(({ basis, contextId, evidenceIds }) => ({
                  basis,
                  contextId,
                  evidenceIds,
                })),
              }),
            ),
          });
          expect(localFacts(largeFacts)).toEqual(localFacts(smallFacts));
          expect(smallFacts.provenance.runs).toEqual(small.serialize().provenance.runs);
          expect(largeFacts.provenance.runs).toEqual(large.serialize().provenance.runs);
          const request = ScopedStructureFixture.request(large, 'architecture');
          const control = ScopedStructureFixture.budget();
          const memory = await VerifiedStructureFacts.collect(
            new InMemoryStructureFacts(large.serialize(), control),
            request,
            control,
          );
          if (memory.kind !== 'ready') throw new Error(memory.reason);
          const wire = new ProjectionWire();
          const scene = (facts: VerifiedStructureFacts) =>
            wire.scene(
              SirProjection.forStructure(facts, 'admitted', ScopedStructureFixture.paging).scene(
                request,
              ),
            );
          const full = wire.scene(
            new SirProjection(large.serialize(), 'admitted', ScopedStructureFixture.paging).scene(
              request,
            ),
          );
          expect(JSON.stringify(scene(expanded.result.value))).toBe(JSON.stringify(full));
          expect(JSON.stringify(scene(memory.value))).toBe(JSON.stringify(full));
          expect(expanded.counters).toMatchObject({
            rows: baseline.counters.rows,
            statements: baseline.counters.statements,
          });
          const dialect = new PgDialect();
          const canonicalLookups = queries.mock.calls
            .map(([, query]) => query)
            .filter((query) =>
              /FROM sir_(?:association|record|coverage|assertion|support_evidence)/u.test(
                dialect.sqlToQuery(query).sql,
              ),
            );
          expect(canonicalLookups.length).toBeGreaterThan(1);
          const measured: {
            indexes: string[];
            sequential: string[];
            rows: number;
            blocks: number;
            ms: number;
          }[] = [];
          for (const lookup of canonicalLookups) {
            const { rows } = await database.db.execute<{
              readonly 'QUERY PLAN': readonly {
                readonly Plan: ExplainNode;
                readonly 'Execution Time': number;
              }[];
            }>(sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${lookup}`);
            const result = rows[0]?.['QUERY PLAN'][0];
            if (result === undefined) throw new Error('Missing PostgreSQL execution plan.');
            const nodes = ExplainPlan.nodes(result.Plan).filter((node) => node['Actual Loops'] > 0);
            const sequential = nodes.flatMap((node) =>
              node['Node Type'] === 'Seq Scan' && node['Relation Name'] !== undefined
                ? [node['Relation Name']]
                : [],
            );
            const indexes = [...new Set(nodes.flatMap((node) => node['Index Name'] ?? []))];
            const visited = nodes
              .filter((node) => node['Relation Name'] !== undefined)
              .reduce(
                (sum, node) =>
                  sum +
                  node['Actual Loops'] *
                    (node['Actual Rows'] +
                      (node['Rows Removed by Filter'] ?? 0) +
                      (node['Rows Removed by Index Recheck'] ?? 0)),
                0,
              );
            measured.push({
              indexes,
              sequential,
              rows: visited,
              blocks: result.Plan['Shared Hit Blocks'] + result.Plan['Shared Read Blocks'],
              ms: result['Execution Time'],
            });
            if (dialect.sqlToQuery(lookup).sql.includes('FROM sir_association')) {
              expect(indexes.join(' ')).toMatch(
                /sir_association_(?:out|in)_idx|sir_association_snapshot_pk_kind_source_id_target_id_key/,
              );
              expect(sequential).not.toContain('sir_association');
            }
          }
          console.info(
            JSON.stringify({ baseline: baseline.counters, expanded: expanded.counters, measured }),
          );
        } finally {
          queries.mockRestore();
        }
      } finally {
        await database.close();
      }
    }, 60_000);

    it('pages a completely verified 275-member module without other modules', async () => {
      const bytes = Buffer.from(
        Array.from({ length: 275 }, (_, index) => `export interface Member${index} {}`).join('\n'),
      );
      const admitted = await ScopedStructureFixture.admitted(
        new Map([
          [ScopedStructureFixture.path, bytes],
          ['unrelated.ts', Buffer.from('export function unrelated() { return 1; }')],
        ]),
      );
      const database = await PostgresTestDatabase.create();
      const writer = PostgresDatabase.open(await database.scopedWriterConnection());
      const wire = new ProjectionWire();
      try {
        await ScopedStructureFixture.publish(writer.db, admitted);
        await expect(
          writer.db.execute(sql`DELETE FROM sir_snapshot_payload_version`),
        ).rejects.toMatchObject({ cause: { code: '42501' } });
        await expect(
          writer.db.execute(sql`DELETE FROM sir_snapshot_verification`),
        ).rejects.toMatchObject({ cause: { code: '42501' } });
        const store = new PostgresStructureReads(database.db, new SirSnapshotSchema());
        const restored = admitted.serialize();
        const complete = new SirProjection(restored, 'admitted', ScopedStructureFixture.paging);
        const request = ScopedStructureFixture.request(admitted, 'membership');

        const project = async (input: typeof request) => {
          const control = ScopedStructureFixture.budget();
          const target = await store.resolve(
            ScopedStructureFixture.workspaceId,
            restored.snapshotId,
            control,
          );
          if (target.kind !== 'ready') throw new Error(target.reason);
          const closure = await store.read(target.value, control, async (facts) =>
            VerifiedStructureFacts.collect(facts, input, control),
          );
          if (closure.kind !== 'ready') throw new Error(closure.reason);
          expect(closure.value.facts.records.length).toBeLessThan(restored.records.length);
          const scoped = SirProjection.forStructure(
            closure.value,
            'admitted',
            ScopedStructureFixture.paging,
          );
          return wire.scene(scoped.scene(input));
        };

        const first = await project(request);
        expect(first).toEqual(wire.scene(complete.scene(request)));
        if (first.kind !== 'member-list' || first.page.nextCursor === undefined)
          throw new Error('Missing the membership continuation.');
        expect(first.scopeMembers).toMatchObject({ kind: 'manifest', count: 276 });
        expect(first.page.totalKnown).toBe(275);
        const next = { ...request, cursor: first.page.nextCursor };
        const second = await project(next);
        expect(second).toEqual(wire.scene(complete.scene(next)));
        if (second.kind !== 'member-list') throw new Error('Missing the second page.');
        expect(second.page.entries).toHaveLength(19);
        expect(second.page.nextCursor).toBeUndefined();
        const graphLimit = {
          ...request,
          mode: 'architecture',
          budget: { maxPrimary: 1, maxNodes: 1, maxEdges: 0 },
        } as const;
        const fallback = await project(graphLimit);
        expect(fallback).toEqual(wire.scene(complete.scene(graphLimit)));
        expect(fallback).toMatchObject({
          kind: 'member-list',
          reason: 'budget',
          page: { totalKnown: 276 },
          scopeMembers: first.scopeMembers,
        });
      } finally {
        await writer.close();
        await database.close();
      }
    }, 30_000);

    it('refuses a previously resolved scope when a repair changes unrelated sealed rows', async () => {
      const admitted = await ScopedStructureFixture.admitted(
        new Map([
          [ScopedStructureFixture.path, Buffer.from('export interface Witness {}')],
          ['unrelated.ts', Buffer.from('export interface Unrelated {}')],
        ]),
      );
      const database = await PostgresTestDatabase.create();
      try {
        await ScopedStructureFixture.publish(database.db, admitted);
        const { snapshotId, records } = admitted.serialize();
        const unrelated = records.find((record) => record.descriptiveName === 'Unrelated');
        if (unrelated === undefined) throw new Error('Missing an unrelated record.');
        const store = new PostgresStructureReads(database.db, new SirSnapshotSchema());
        const control = ScopedStructureFixture.budget();
        const target = await store.resolve(ScopedStructureFixture.workspaceId, snapshotId, control);
        if (target.kind !== 'ready') throw new Error(target.reason);
        const verifier = new PostgresSirSealVerification(
          new PostgresSirRows(new SirSnapshotSchema()),
        );
        await expect(
          database.db.transaction(
            async (tx) =>
              await verifier.verifyAndStamp(tx, {
                workspaceId: ScopedStructureFixture.workspaceId,
                snapshotId,
                snapshotKey: target.value.seal.snapshotKey,
                authority: { kind: 'trusted-history', expectedReceipt: '0'.repeat(64) },
              }),
          ),
        ).rejects.toThrow(/production authority/);
        const request = ScopedStructureFixture.request(admitted, 'architecture');
        const view = await store.read(target.value, control, async (facts) =>
          VerifiedStructureFacts.collect(facts, request, control),
        );
        if (view.kind !== 'ready') throw new Error(view.reason);
        const scene = new ProjectionWire().scene(
          SirProjection.forStructure(view.value, 'admitted').scene(request),
        );
        const changed = Promise.withResolvers<void>();
        const commit = Promise.withResolvers<void>();
        const repair = database.db.transaction(async (tx) => {
          await tx.execute(sql`ALTER TABLE sir_record DISABLE TRIGGER sir_record_sealed_payload`);
          await tx.execute(sql`
          UPDATE sir_record SET payload = jsonb_set(payload::jsonb, '{descriptiveName}', '"Updated"')::json
          WHERE record_id = ${unrelated.id}`);
          await tx.execute(sql`ALTER TABLE sir_record ENABLE TRIGGER sir_record_sealed_payload`);
          changed.resolve();
          await commit.promise;
        });
        void repair.catch(changed.reject);
        await changed.promise;
        const registration = store.rememberIssued(target.value, scene, control);
        try {
          await expect
            .poll(
              async () => {
                const { rows } = await database.db.execute(sql`
              SELECT 1 FROM pg_stat_activity WHERE wait_event = 'advisory'
                AND query LIKE '%pg_advisory_xact_lock_shared%'`);
                return rows.length;
              },
              { timeout: 1000 },
            )
            .toBe(1);
        } finally {
          commit.resolve();
          await repair;
          await registration;
        }
        await expect(registration).resolves.toEqual({ kind: 'failed', reason: 'unavailable' });
        await expect(
          store.issuedRequest(
            ScopedStructureFixture.workspaceId,
            snapshotId,
            scene.sceneId,
            control,
          ),
        ).resolves.toEqual({ kind: 'failed', reason: 'unavailable' });
        await expect(
          store.read(target.value, control, async (facts) =>
            VerifiedStructureFacts.collect(facts, request, control),
          ),
        ).resolves.toEqual({ kind: 'failed', reason: 'unavailable' });
        await expect(
          store.resolve(
            ScopedStructureFixture.workspaceId,
            snapshotId,
            ScopedStructureFixture.budget(),
          ),
        ).resolves.toEqual({ kind: 'failed', reason: 'unavailable' });
      } finally {
        await database.close();
      }
    }, 30_000);
  },
);
