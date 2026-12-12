import type { WorkHandoffProof } from '../../src/feature/semantic-model/domain/workflow-evidence-policy';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';
import { describe, expect, it } from 'vitest';
import { SemanticBindingService } from '../../src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../src/feature/semantic-model/contract/semantic-findings-contract';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptSqlHandoffs } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sql-handoffs';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

const origin = { repository: 'fixture:durable-queue', revision: 'fixed' };
const schema = `import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
export const tenants = sqliteTable('tenant', {
  id: text('id').primaryKey(), revision: text('revision').notNull(),
});
export const tasks = sqliteTable('task', {
  id: text('task_id').primaryKey().$defaultFn(() => newId()),
  tenant: text('tenant_id').notNull(), hash: text('source_hash').notNull(),
  status: text('state').notNull(), due: integer('eligible_at').notNull(),
  lease: integer('lease_until'),
});`;
const writer = `import { tasks, tenants } from './schema.js';
import { State } from './states.js';
export function schedule(db, tenant, hash, now) {
  return db.transaction((tx) => {
    tx.insert(tenants).values({ id: tenant, revision: hash }).run();
    tx.insert(tasks).values({ tenant, hash, status: State.Waiting, due: now }).run();
  }, { behavior: 'immediate' });
}`;
const store = `import { and, eq, lte, or } from 'drizzle-orm';
import { tasks, tenants } from './schema.js';
import { State } from './states.js';
export class Store {
  constructor(private readonly db) {}
  lease(now, tenant) {
    return this.db.transaction((tx) => {
      const row = tx.select({ task: tasks, tenant: tenants }).from(tasks)
        .innerJoin(tenants, and(eq(tenants.id, tasks.tenant), eq(tenants.revision, tasks.hash)))
        .where(and(tenant === undefined ? undefined : eq(tasks.tenant, tenant), or(
          and(eq(tasks.status, State.Waiting), lte(tasks.due, now)),
          and(eq(tasks.status, State.Running), lte(tasks.lease, now)),
        )))
        .orderBy(tasks.due, tasks.id).get();
      if (row === undefined) return undefined;
      tx.update(tasks).set({ status: State.Running, lease: now + 100 })
        .where(eq(tasks.id, row.task.id)).run();
      return { item: this.reference(row.task, row.tenant, 'default') };
    }, { behavior: 'immediate' });
  }
  private reference(task, tenant, channel) {
    return { id: task.id, source: { channel, hash: task.hash }, tenant: tenant.id };
  }
}`;
const worker = `export class Worker {
  constructor(private readonly deps: { store: StorePort; handler: HandlerPort }) {}
  process(now, tenant) {
    const lease = this.deps.store.lease(now, tenant);
    if (lease === undefined) return false;
    this.deps.handler.perform(lease.item);
    return true;
  }
}`;
const runtime = `import { Store } from './store.js';
import { Worker } from './worker.js';
export function tick(db, handler, now, tenant) {
  const worker = new Worker({ store: new Store(db), handler });
  return worker.process(now, tenant);
}`;

class DrizzleHandoffFixture {
  private constructor() {}

  public static files(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
  ): { readonly source: ReadonlyMap<string, Buffer>; readonly reader: PinnedSourceReader } {
    const source = new Map(
      Object.entries({
        'schema.ts': schema,
        'writer.ts': writer,
        'store.ts': store,
        'worker.ts': worker,
        'runtime.ts': runtime,
        'states.ts': "export const State = { Waiting: 'waiting', Running: 'running' } as const;",
        ...overrides,
      }).map(([path, text]) => [path, Buffer.from(text)]),
    );
    const reader = { read: (_origin: typeof origin, path: string) => source.get(path) };
    return { source, reader };
  }

  public static proof(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
  ): WorkHandoffProof | undefined {
    const { reader } = DrizzleHandoffFixture.files(overrides);
    const pinned = new PinnedEvidence(EvidenceRevisions.create(origin, []), reader);
    const lines = (path: string, startLine: number, endLine: number) =>
      pinned.locate(origin, path, { startLine, endLine });
    const evidence = {
      write: lines('writer.ts', 6, 6),
      claim: lines('store.ts', 6, 19),
      dispatch: lines('runtime.ts', 4, 5),
      mediator: lines('schema.ts', 5, 10),
      consumer: lines('worker.ts', 3, 8),
    };
    return new TypeScriptSqlHandoffs(origin, reader).handoff(evidence);
  }
}

describe('SQLite query-builder work handoffs', () => {
  it('connects the scheduling step to the worker entry with a qualified canonical handoff', () => {
    const { source, reader } = DrizzleHandoffFixture.files();
    const startedAt = '2026-12-05T00:00:00.000Z';
    const draft = new TypeScriptSirAnalysis().extract({
      origin,
      startedAt,
      files: [...source].map(([path, bytes]) => ({ path, bytes })),
    });
    const structure = draft.candidate();
    const anchor = (path: string, startLine: number, endLine = startLine) => ({
      path,
      range: { kind: 'lines', startLine, endLine },
    });
    const writerAnchor = anchor('writer.ts', 3, 8);
    const consumerAnchor = anchor('worker.ts', 3, 8);
    const eligibility = anchor('store.ts', 10, 13);
    const producer = {
      kind: 'source',
      anchor: { ...writerAnchor, kind: 'callable', qualifiedSymbol: 'schedule' },
    };
    const consumer = {
      kind: 'source',
      anchor: { ...consumerAnchor, kind: 'callable', qualifiedSymbol: 'Worker.process' },
    };
    const evidence = [writerAnchor, consumerAnchor];
    const identity = {
      runId: 'offline/query-builder',
      federationSha256: structure.ontology.federationSha256,
    };
    const raw = Buffer.from(
      JSON.stringify({
        ...identity,
        version: 'narys-semantic-findings/v1',
        ontologySelection: [
          { module: 'software', applicability: 'applicable', evidence },
          { module: 'background_work_and_events', applicability: 'applicable', evidence },
        ],
        findings: [
          {
            kind: 'qualified-relationship',
            id: 'handoff',
            basis: 'inferred',
            evidence,
            relationship: {
              kind: 'static-work-handoff',
              producer,
              consumer,
              work: writerAnchor,
              mediator: anchor('schema.ts', 5, 10),
              write: anchor('writer.ts', 6),
              claim: anchor('store.ts', 6, 19),
              dispatch: anchor('runtime.ts', 4, 5),
              eligibility: [eligibility],
              correlation: [{ producer: anchor('writer.ts', 6), consumer: anchor('store.ts', 9) }],
            },
          },
          {
            kind: 'workflow',
            id: 'schedule-work',
            basis: 'inferred',
            name: 'Process pending work',
            objective: 'Schedule work and process the matching claim.',
            evidence,
            entries: ['schedule'],
            steps: [
              { id: 'schedule', name: 'Schedule', participant: producer, occurrence: writerAnchor },
              { id: 'process', name: 'Process', participant: consumer, occurrence: consumerAnchor },
            ],
            transitions: [
              {
                from: 'schedule',
                to: 'process',
                basis: 'inferred',
                evidence,
                conditions: [eligibility],
                progression: { kind: 'handoff', witness: { kind: 'finding', id: 'handoff' } },
              },
            ],
          },
        ],
      }),
    );
    const result = new SemanticBindingService({
      origin,
      structure,
      source: reader,
      workflowEvidence: new TypeScriptSqlHandoffs(origin, reader),
      producer: {
        id: 'fixture',
        producer: 'codex',
        producerVersion: 'fixture',
        startedAt,
        inputSha256: CanonicalIdentity.sha256(raw),
      },
    }).bind(SemanticFindingsContract.decode(raw, identity));
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    expect(result.dispositions.map(({ status }) => status)).toEqual(['bound', 'bound']);
    const handoff = snapshot.records.find(
      (r) => r.kind === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff,
    );
    expect(snapshot.records.find((r) => r.kind === RecordKinds.WorkflowTransition)).toMatchObject({
      progressionKind: 'handoff',
      witnessId: handoff?.id,
    });
  });

  it('correlates the pending insert and immediate claim to the guarded use of the wired store', () => {
    const result = DrizzleHandoffFixture.proof();
    expect(result).toMatchObject({
      resource: 'task',
      keys: ['source_hash', 'task_id', 'tenant_id'],
      write: { path: 'writer.ts', range: { startLine: 6 } },
      claim: { path: 'store.ts', range: { startLine: 16 } },
      dispatch: { path: 'runtime.ts', range: { startLine: 5 } },
      eligibility: { path: 'worker.ts', range: { startLine: 5 } },
    });
    expect(
      result?.executionEvidence?.some(
        ({ path, range }) => path === 'worker.ts' && range.startLine === 6,
      ),
    ).toBe(true);
  });

  it.each([
    ['deferred claim', { 'store.ts': store.replace("'immediate'", "'deferred'") }],
    ['different candidate row', { 'store.ts': store.replace('row.task.id', 'tenant') }],
    [
      'candidate mutated before the claim',
      {
        'store.ts': store.replace(
          '      tx.update(tasks)',
          '      row.task.id = tenant;\n      tx.update(tasks)',
        ),
      },
    ],
    [
      'unknown mandatory selection condition',
      {
        'store.ts': store.replace(
          'tenant === undefined ? undefined : eq(tasks.tenant, tenant)',
          'false ? undefined : unknownPredicate()',
        ),
      },
    ],
    ['different input to the handler', { 'worker.ts': worker.replace('lease.item', 'tenant') }],
    ['missing store wiring', { 'runtime.ts': runtime.replace('new Store(db)', 'handler') }],
    [
      'constructor overrides the wired store',
      {
        'worker.ts': worker.replace(
          'handler: HandlerPort }) {}',
          'handler: HandlerPort }) { this.deps = other; }',
        ),
      },
    ],
    ['ineligible initial state', { 'writer.ts': writer.replace('State.Waiting', "'closed'") }],
    [
      'unmatched joined revision',
      { 'writer.ts': writer.replace('revision: hash', "revision: 'stale'") },
    ],
  ])('withholds the claim for %s', (_reason, overrides) => {
    expect(DrizzleHandoffFixture.proof(overrides)).toBeUndefined();
  });
});
