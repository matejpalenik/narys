import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { cpus, platform, release, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Snapshot } from '@narys/semantic-model';
import { SirProjection } from '@narys/projection/engine';
import type { ScopedProjectionRequest } from '@narys/projection/scoped-model';
import pins from '@narys/projection/scoped-policy-pins.json';
import { ScopedProjectionWire } from '@narys/projection/scoped-wire';
import { VerifiedStructureFacts } from '@narys/projection/structural-projection-read';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { PostgresStructureReads } from '../../src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads';
import { PostgresTestDatabase } from './postgres-test-database';
import { ScopedStructureFixture } from './scoped-structure-fixture';

const trials = 30;
const concurrency = 4;
const freshProcessTrials = 3;
const freshReaderFlag = '--measure-fresh-reader';

const freshReaderInput = z.object({ connection: z.string(), request: z.unknown() });
const freshReaderOutput = z.object({
  digest: z.string().regex(/^[a-f0-9]{64}$/u),
  readMs: z.number().nonnegative(),
  cpuMs: z.number().nonnegative(),
  peakRssKiB: z.number().int().positive(),
});

/** An admitted revision and the exact callable selected during pinned public replay. */
interface PublicBenchmarkRevision {
  readonly snapshot: SirSnapshot;
  readonly callableId: string;
}

/** The two admitted revisions and their common source module. */
interface PublicBenchmarkPair {
  readonly before: PublicBenchmarkRevision;
  readonly after: PublicBenchmarkRevision;
  readonly path: string;
}

/** Reproduces local scope measurements against real, isolated PostgreSQL data and restricted roles. */
export class ProjectionBenchmark {
  /** Measures both public seals after advancing one disposable workspace to the new revision. */
  static async measurePublicPair(pair: PublicBenchmarkPair) {
    const { workspaceId } = ScopedStructureFixture;
    const before = this.publicScope(pair.before, pair.path);
    const after = this.publicScope(pair.after, pair.path);
    if (
      before.origin.repository !== after.origin.repository ||
      before.origin.revision === after.origin.revision
    )
      throw new Error('Public measurements require two revisions of the same repository.');
    const database = await PostgresTestDatabase.create();
    try {
      const beforePublication = performance.now();
      const restored = await ScopedStructureFixture.publish(database.db, pair.before.snapshot);
      const beforePublicationMs = this.round(performance.now() - beforePublication);
      const afterPublication = performance.now();
      await restored.publish(
        await restored.request(workspaceId, after.origin),
        pair.after.snapshot,
      );
      const afterPublicationMs = this.round(performance.now() - afterPublication);
      const head = await PostgresQuery.first<{ snapshotId: string }>(
        database.db,
        sql`
          SELECT s.snapshot_id AS "snapshotId" FROM sir_workspace_head h
          JOIN sir_snapshot s ON s.snapshot_pk = h.active_snapshot_pk
          WHERE h.workspace_id = ${workspaceId} AND s.workspace_id = h.workspace_id`,
      );
      if (head?.snapshotId !== after.canonical.snapshotId)
        throw new Error('The active snapshot does not match the second public revision.');
      await database.db.execute(sql`ANALYZE sir_record`);
      await database.db.execute(sql`ANALYZE sir_association`);
      const storage = await PostgresQuery.first<{ bytes: number }>(
        database.db,
        sql`SELECT pg_database_size(current_database())::float8 AS bytes`,
      );
      if (storage === undefined) throw new Error('Missing PostgreSQL database size.');
      const connection = await database.scopedReaderConnection();
      const history = await this.measurePublished(
        connection,
        before.canonical,
        before.request,
        before.moduleId,
        pair.before.callableId,
      );
      const current = await this.measurePublished(
        connection,
        after.canonical,
        after.request,
        after.moduleId,
        pair.after.callableId,
      );
      return {
        environment: this.environment(),
        policy: pins.policyDigest,
        trials,
        concurrency,
        freshProcessTrials,
        beforePublicationMs,
        afterPublicationMs,
        databaseBytes: storage.bytes,
        activeSnapshot: head.snapshotId,
        before: history,
        after: current,
      };
    } finally {
      await database.close();
    }
  }

  private static publicScope(input: PublicBenchmarkRevision, path: string) {
    const canonical = input.snapshot.serialize();
    const revision = input.snapshot.record(canonical.sourceRevisionId);
    const moduleKey = CanonicalIdentity.sourceModuleKey(path).key;
    const sourceModule = canonical.records.find(
      (record) => record.kind === 'SourceModule' && record.identity.key === moduleKey,
    );
    const callable = input.snapshot.record(CanonicalIdentity.decodeRecordId(input.callableId));
    if (
      revision?.kind !== 'SourceRevision' ||
      sourceModule === undefined ||
      callable?.kind !== 'Callable' ||
      !callable.evidenceIds.some((id) => {
        const span = input.snapshot.record(id);
        return span?.kind === 'SourceSpan' && span.path === path;
      })
    )
      throw new Error('The pinned revision does not establish the benchmark scope.');
    const origin = {
      repository: revision.repositoryIdentifier,
      revision: revision.revisionIdentifier,
    };
    const request = new ScopedProjectionWire().request({
      schemaVersion: pins.version,
      scope: {
        snapshotId: canonical.snapshotId,
        anchor: { kind: 'record', recordId: callable.id },
        lens: 'body',
        perspective: 'behaviour',
        context: { kind: 'contextless' },
        route: [],
        policyVersion: pins.version,
        policyDigest: pins.policyDigest,
      },
      detail: 'implementation',
      mode: 'control-flow',
      expandedNodeIds: [],
      budget: { maxPrimary: 256, maxNodes: 512, maxEdges: 1024 },
    });
    return { origin, canonical, request, moduleId: sourceModule.id };
  }

  static async run() {
    const fixed = await this.measure('fixed-scope', 18, 0);
    const workloads = [fixed];
    for (const unrelated of [240, 1_200]) {
      const enlarged = await this.measure('fixed-scope', 18, unrelated);
      if (
        enlarged.work.statements !== fixed.work.statements ||
        enlarged.work.rows !== fixed.work.rows ||
        enlarged.work.bytes !== fixed.work.bytes ||
        enlarged.work.items !== fixed.work.items ||
        enlarged.sceneBytes !== fixed.sceneBytes
      )
        throw new Error('Unrelated growth changed the fixed scope’s semantic work.');
      workloads.push(enlarged);
    }
    workloads.push(await this.measure('high-fan-out', 275, 0));
    const { path } = ScopedStructureFixture;
    const calls = Array.from({ length: 20 }, (_, index) => `  target(${index});`).join('\n');
    const unrelated = Array.from(
      { length: 60 },
      (_, index) => `export function other${index}() { return otherTarget(${index}); }`,
    ).join('\n');
    const grouped = await this.measure(
      'grouped-invocations',
      20,
      60,
      new Map([
        [
          path,
          Buffer.from(
            `function target(index: number) { return index; }\nexport function batch() {\n${calls}\n}`,
          ),
        ],
        [
          'unrelated.ts',
          Buffer.from(`function otherTarget(index: number) { return index; }\n${unrelated}`),
        ],
      ]),
    );
    if (grouped.groupedContributions !== 20)
      throw new Error('The benchmark did not retain the 20 invocation contributions.');
    workloads.push(grouped);
    const branches = Array.from(
      { length: 32 },
      (_, index) => `if (index === ${index}) return index;`,
    ).join('\n');
    const body = await this.measure(
      'executable-cleanup',
      32,
      0,
      new Map([
        [
          path,
          Buffer.from(
            `function clean() {}\nexport function choose(index: number) { try {\n${branches}\nthrow 2;\n} finally { clean(); } }`,
          ),
        ],
      ]),
      { bodyCallable: 'choose' },
    );
    if (
      body.result !== 'graph' ||
      body.executableTransitions === 0 ||
      !body.cleanupResumes.includes('return') ||
      !body.cleanupResumes.includes('throw')
    )
      throw new Error('The benchmark did not measure an exact executable cut.');
    workloads.push(body);
    workloads.push(
      await this.measure(
        'cyclic-imports',
        0,
        0,
        new Map([
          [
            path,
            Buffer.from("import { next } from './next'; export function first() { return next; }"),
          ],
          [
            'next.ts',
            Buffer.from(
              "import { first } from './types'; export function next() { return first; }",
            ),
          ],
        ]),
      ),
    );
    workloads.push(
      await this.measure(
        'deep-re-export',
        0,
        0,
        new Map([
          [
            path,
            Buffer.from(
              "import { value } from './barrel0'; export function entry() { return value; }",
            ),
          ],
          ...Array.from({ length: 44 }, (_, index): [string, Buffer] => [
            `barrel${index}.ts`,
            Buffer.from(
              index === 43
                ? 'export const value = 73;'
                : `export { value } from './barrel${index + 1}';`,
            ),
          ]),
        ]),
      ),
    );
    workloads.push(await this.measure('historical-scope', 18, 240, undefined, { advance: true }));
    return {
      environment: this.environment(),
      policy: pins.policyDigest,
      trials,
      concurrency,
      coldState:
        'First scope request after admission and reader role validation. Shared database pages may be warm.',
      freshProcessState:
        'Three Node.js processes per workload, each with a new connection pool. PostgreSQL, operating-system and transpiler caches may be warm. Process time includes startup, role validation, the first read, and shutdown.',
      measuredBoundary:
        'Seal verification, read transaction, work budgets, materialization, serialization and wire validation. Provider authorization and rendering are excluded.',
      workloads,
    };
  }

  private static environment() {
    return {
      node: process.version,
      platform: platform(),
      release: release(),
      cpu: cpus()[0]?.model,
      logicalCores: cpus().length,
      memoryBytes: totalmem(),
    };
  }

  private static async measure(
    name: string,
    scoped: number,
    unrelated: number,
    files?: ReadonlyMap<string, Buffer>,
    options: { readonly advance?: boolean; readonly bodyCallable?: string } = {},
  ) {
    const { workspaceId, path, origin } = ScopedStructureFixture;
    const declarations = (count: number, label: string) =>
      Buffer.from(
        Array.from(
          { length: count },
          (_, index) => `export interface ${label}${index} { value: number }\n`,
        ).join(''),
      );
    const input = new Map(files ?? [[path, declarations(scoped, 'Selected')]]);
    if (unrelated > 0 && !input.has('unrelated.ts'))
      input.set('unrelated.ts', declarations(unrelated, 'Other'));
    const snapshot = await ScopedStructureFixture.admitted(input);
    const canonical = snapshot.serialize();
    const database = await PostgresTestDatabase.create();
    try {
      const connection = await database.scopedReaderConnection();
      const restored = await ScopedStructureFixture.publish(database.db, snapshot);
      if (options.advance) {
        const head = { ...origin, revision: '8'.repeat(40) };
        const next = await ScopedStructureFixture.admitted(
          new Map([[path, declarations(scoped + 1, 'Selected')]]),
          head,
        );
        await restored.publish(await restored.request(workspaceId, head), next);
        if ((await restored.active(workspaceId))?.snapshotId !== next.serialize().snapshotId)
          throw new Error('The benchmark did not advance to the next revision.');
      }
      await database.db.execute(sql`ANALYZE sir_record`);
      const wire = new ScopedProjectionWire();
      const legacy = ScopedStructureFixture.request(snapshot, 'architecture');
      const body =
        options.bodyCallable === undefined
          ? undefined
          : canonical.records.find(
              (record) =>
                record.kind === 'Callable' && record.callableName === options.bodyCallable,
            );
      if (options.bodyCallable !== undefined && body === undefined)
        throw new Error('The benchmark source did not establish the requested callable.');
      const request = wire.request({
        ...legacy,
        ...(body === undefined
          ? {}
          : {
              mode: 'control-flow',
              detail: 'implementation',
              budget: { maxPrimary: 256, maxNodes: 512, maxEdges: 1024 },
            }),
        schemaVersion: pins.version,
        scope: {
          ...legacy.scope,
          ...(body === undefined
            ? {}
            : {
                anchor: { kind: 'record', recordId: body.id },
                lens: 'body',
                perspective: 'behaviour',
              }),
          policyVersion: pins.version,
          policyDigest: pins.policyDigest,
        },
      });
      const caller = canonical.records.find(
        (record) => record.kind === 'Callable' && record.callableName === 'batch',
      );
      if (legacy.scope.anchor.kind !== 'record')
        throw new Error('The benchmark requires the fixture’s exact module.');
      return {
        name,
        scoped,
        unrelated,
        ...(await this.measurePublished(
          connection,
          canonical,
          request,
          legacy.scope.anchor.recordId,
          caller?.id,
        )),
      };
    } finally {
      await database.close();
    }
  }

  private static async measurePublished(
    connection: string,
    canonical: Snapshot,
    request: ScopedProjectionRequest,
    moduleId: string,
    callerId?: string,
  ) {
    const { workspaceId } = ScopedStructureFixture;
    const schema = new SirSnapshotSchema();
    const wire = new ScopedProjectionWire();
    const reader = PostgresDatabase.open(connection);
    try {
      const store = new PostgresStructureReads(reader.db, schema);
      await store.requireReadPrivileges();
      const read = () => this.read(store, wire, request);
      const cold = await read();
      const fresh = Array.from({ length: freshProcessTrials }, () =>
        this.freshProcess(connection, request),
      );
      const sequential = [];
      for (let index = 0; index < trials; index++) sequential.push(await read());
      const overlapping = [];
      for (let batch = 0; batch < Math.ceil(trials / concurrency); batch++) {
        const count = Math.min(concurrency, trials - overlapping.length);
        overlapping.push(...(await Promise.all(Array.from({ length: count }, () => read()))));
      }
      if ([...fresh, ...sequential, ...overlapping].some(({ digest }) => digest !== cold.digest))
        throw new Error('The identical scope produced different output.');
      const started = performance.now();
      const full = await new PostgresSirStore(reader.db, schema).find(
        workspaceId,
        canonical.snapshotId,
      );
      if (full === undefined) throw new Error('Missing complete sealed snapshot.');
      const fullScene = wire.scene(
        SirProjection.forScopedRequest(
          full,
          request,
          'admitted',
          ScopedStructureFixture.paging,
        ).scene(request),
      );
      const fullBytes = JSON.stringify(fullScene);
      const fullRestoreMs = performance.now() - started;
      if (CanonicalIdentity.sha256(fullBytes) !== cold.digest)
        throw new Error('The whole snapshot changed the result for this scope.');

      const stats = await PostgresQuery.first<{ version: string }>(
        reader.db,
        sql`SELECT current_setting('server_version') AS version`,
      );
      const plan = await PostgresQuery.rows<{ 'QUERY PLAN': unknown }>(
        reader.db,
        sql`
        EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
        SELECT target_id FROM sir_association
        WHERE snapshot_pk = (SELECT snapshot_pk FROM sir_snapshot WHERE workspace_id = ${workspaceId}
          AND snapshot_id = ${canonical.snapshotId})
          AND source_id = ${moduleId}
          AND kind = 'Declares'`,
      );
      const callerPlan =
        callerId === undefined
          ? undefined
          : await PostgresQuery.first<{ 'QUERY PLAN': unknown }>(
              reader.db,
              sql`
              EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
              SELECT payload::text FROM sir_record
              WHERE snapshot_pk = (SELECT snapshot_pk FROM sir_snapshot WHERE workspace_id = ${workspaceId}
                AND snapshot_id = ${canonical.snapshotId}) AND kind = 'CallSite'
                AND narys_sir_index_json(payload)->>'callerId' = ${callerId}`,
            );
      return {
        postgres: stats?.version,
        snapshot: canonical.snapshotId,
        anchor: request.scope.anchor,
        sceneDigest: cold.digest,
        records: canonical.records.length,
        associations: canonical.associations.length,
        contexts: canonical.contexts.length,
        assertionSupports: [
          ...canonical.provenance.facts,
          ...canonical.provenance.associations,
        ].reduce((sum, fact) => sum + fact.supports.length, 0),
        result: cold.graph,
        disclosures: cold.disclosures,
        cleanupResumes: cold.cleanupResumes,
        executableTransitions: cold.executableTransitions,
        groupedContributions: cold.groupedContributions,
        decodedScopeRecords: cold.records,
        sceneBytes: cold.sceneBytes,
        coldMs: this.round(cold.time),
        freshProcess: {
          read: this.percentiles(fresh.map(({ readMs }) => readMs)),
          total: this.percentiles(fresh.map(({ elapsedMs }) => elapsedMs)),
          cpu: this.percentiles(fresh.map(({ cpuMs }) => cpuMs)),
          peakRssKiB: Math.max(...fresh.map(({ peakRssKiB }) => peakRssKiB)),
        },
        fullRestoreMs: this.round(fullRestoreMs),
        warm: this.percentiles(sequential.map(({ time }) => time)),
        overlapping: this.percentiles(overlapping.map(({ time }) => time)),
        samplesMs: {
          freshRead: fresh.map(({ readMs }) => this.round(readMs)),
          warm: sequential.map(({ time }) => this.round(time)),
          overlapping: overlapping.map(({ time }) => this.round(time)),
        },
        work: cold.work,
        processRssBytes: process.memoryUsage().rss,
        plan: plan[0]?.['QUERY PLAN'],
        callerPlan: callerPlan?.['QUERY PLAN'],
      };
    } finally {
      await reader.close();
    }
  }

  private static async read(
    store: PostgresStructureReads,
    wire: ScopedProjectionWire,
    request: ScopedProjectionRequest,
  ) {
    const snapshotId = CanonicalIdentity.decodeSnapshotId(request.scope.snapshotId);
    const started = performance.now();
    const control = ScopedStructureFixture.budget();
    const target = await store.resolve(ScopedStructureFixture.workspaceId, snapshotId, control);
    if (target.kind !== 'ready') throw new Error(target.reason);
    const facts = await store.read(target.value, control, async (input) =>
      VerifiedStructureFacts.collect(input, request, control),
    );
    if (facts.kind !== 'ready') throw new Error(facts.reason);
    const scene = wire.scene(
      SirProjection.forScopedRequest(
        facts.value,
        request,
        'admitted',
        ScopedStructureFixture.paging,
      ).scene(request),
    );
    const bytes = JSON.stringify(scene);
    const transitions = scene.flowInventory?.incident;
    const cleanupResumes =
      scene.kind === 'graph'
        ? [
            ...new Set(
              scene.edges.flatMap((edge) =>
                edge.kind === 'control-flow' &&
                edge.qualifier.transitionKind === 'finally-resume' &&
                edge.qualifier.cleanup !== undefined
                  ? [edge.qualifier.cleanup.completionKind]
                  : [],
              ),
            ),
          ].sort()
        : [];
    return {
      time: performance.now() - started,
      work: control.metrics(),
      sceneBytes: Buffer.byteLength(bytes),
      records: facts.value.facts.records.length,
      graph: scene.kind,
      disclosures: [...new Set(scene.disclosures.map(({ reason }) => reason))].sort(),
      cleanupResumes,
      executableTransitions:
        transitions === undefined
          ? 0
          : transitions.kind === 'inline'
            ? transitions.ids.length
            : transitions.count,
      groupedContributions:
        scene.kind === 'graph'
          ? Math.max(0, ...(scene.relationshipExtents ?? []).map(({ totalKnown }) => totalKnown))
          : 0,
      digest: CanonicalIdentity.sha256(bytes),
    };
  }

  private static freshProcess(connection: string, request: ScopedProjectionRequest) {
    const started = performance.now();
    const child = spawnSync(
      process.execPath,
      ['--import', 'tsx', fileURLToPath(import.meta.url), freshReaderFlag],
      {
        input: JSON.stringify({ connection, request }),
        env: { PATH: process.env.PATH, NODE_ENV: process.env.NODE_ENV },
        encoding: 'utf8',
        timeout: 20_000,
      },
    );
    const elapsedMs = performance.now() - started;
    if (child.status !== 0 || child.error !== undefined)
      throw new Error('The fresh projection reader did not complete successfully.');
    return { ...freshReaderOutput.parse(JSON.parse(child.stdout)), elapsedMs };
  }

  /** Executes a single bound read and emits measurements from this process. */
  static async measureFreshReader(): Promise<void> {
    const input = freshReaderInput.parse(JSON.parse(readFileSync(0, 'utf8')));
    const connection = URL.parse(input.connection);
    if (
      connection === null ||
      !/^\/narys_test_[0-9a-f]{32}$/u.test(connection.pathname) ||
      !/^narys_reader_[0-9a-f]{32}$/u.test(connection.username)
    )
      throw new Error('The benchmark requires a dedicated scoped reader on a test database.');
    const base = new URL(connection);
    base.pathname = '/narys_test';
    PostgresTestDatabase.localTestUrl(base.toString());
    const wire = new ScopedProjectionWire();
    const request = wire.request(input.request);
    const database = PostgresDatabase.open(connection.toString());
    try {
      const store = new PostgresStructureReads(database.db, new SirSnapshotSchema());
      await store.requireReadPrivileges();
      const { digest, time } = await this.read(store, wire, request);
      const { userCPUTime, systemCPUTime, maxRSS } = process.resourceUsage();
      process.stdout.write(
        JSON.stringify({
          digest,
          readMs: time,
          cpuMs: (userCPUTime + systemCPUTime) / 1000,
          peakRssKiB: maxRSS,
        }),
      );
    } finally {
      await database.close();
    }
  }

  private static round(number: number): number {
    return Math.round(number * 100) / 100;
  }

  private static percentiles(values: readonly number[]) {
    const ordered = values.toSorted((a, b) => a - b);
    const p = (fraction: number) =>
      this.round(ordered[Math.max(0, Math.ceil(ordered.length * fraction) - 1)] ?? 0);
    return { samples: values.length, p50Ms: p(0.5), p95Ms: p(0.95), p99Ms: p(0.99) };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === freshReaderFlag) await ProjectionBenchmark.measureFreshReader();
  else process.stdout.write(JSON.stringify(await ProjectionBenchmark.run(), null, 2) + '\n');
}
