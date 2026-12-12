import type { WorkHandoffProof } from '../../src/feature/semantic-model/domain/workflow-evidence-policy';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';
import { describe, expect, it } from 'vitest';
import { SemanticBindingService } from '../../src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../src/feature/semantic-model/contract/semantic-findings-contract';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { TypeScriptSqlHandoffs } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sql-handoffs';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

const origin = { repository: 'fixture:dependent-lease', revision: 'fixed' };
const schema = `import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
export const scopes = sqliteTable('scope', {
  id: text('scope_id').primaryKey(), head: text('head').notNull(), name: text('name').notNull(),
});
export const inputs = sqliteTable('input', {
  id: text('input_id').primaryKey(), scope: text('scope_id').notNull(), hash: text('input_hash').notNull(),
  state: text('state').notNull(), stage: text('stage').notNull(),
  token: text('token'), until: integer('until'), digest: text('result_digest'),
});
export const operations = sqliteTable('operation', {
  input: text('input_id').primaryKey().references(() => inputs.id),
  format: text('format').notNull(), due: integer('due').notNull(),
  token: text('token'), until: integer('until'), done: integer('done'),
});`;

const writer = `import { and, eq, gt } from 'drizzle-orm';
import { inputs, scopes } from './schema.js';
export class InputStore {
  constructor(private readonly db) {}
  complete(lease, result) {
    return this.db.transaction((tx) => {
      const saved = tx.update(inputs).set({ state: 'ready', token: null, until: null, digest: result })
        .where(and(this.fence(lease), eq(inputs.stage, 'prepare'))).run();
      if (saved.changes !== 1) return false;
      return true;
    }, { behavior: 'immediate' });
  }
  private fence({ item, token }) {
    return and(eq(inputs.id, item.id), eq(inputs.scope, item.scope), eq(inputs.hash, item.source.hash),
      eq(inputs.state, 'processing'), eq(inputs.token, token), gt(inputs.until, Date.now()));
  }
  readReady(item, format) {
    const row = this.db.select({ input: inputs, scope: scopes }).from(inputs)
      .innerJoin(scopes, and(eq(scopes.id, inputs.scope), eq(scopes.head, inputs.hash)))
      .where(and(eq(inputs.id, item.id), eq(inputs.scope, item.scope), eq(inputs.hash, item.source.hash),
        eq(inputs.stage, 'prepare'), eq(inputs.state, 'ready'), eq(scopes.name, item.source.name)))
      .get();
    if (row === undefined || row.input.digest === null) return undefined;
    return { item: this.reference(row.input, row.scope, format), digest: row.input.digest };
  }
  private reference(input, scope, format) {
    return { id: input.id, scope: scope.id, source: { hash: input.hash, name: scope.name }, format };
  }
}`;

const claimant = `import { and, eq, isNull, lte, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { inputs, operations, scopes } from './schema.js';
import { InputStore } from './writer.js';
export class OperationStore {
  constructor(private readonly db) {}
  lease(now, format) {
    return this.db.transaction((tx) => {
      const selected = tx.select({ input: inputs, scope: scopes, operation: operations }).from(inputs)
        .innerJoin(scopes, and(eq(inputs.scope, scopes.id), eq(inputs.hash, scopes.head)))
        .leftJoin(operations, eq(inputs.id, operations.input))
        .where(and(eq(inputs.stage, 'prepare'), eq(inputs.state, 'ready'), isNull(operations.done),
          or(isNull(operations.input), and(eq(operations.format, format), lte(operations.due, now),
            or(isNull(operations.until), lte(operations.until, now))))))
        .get();
      if (!selected) return undefined;
      const { input, scope, operation } = selected;
      const prepared = new InputStore(tx).readReady({ id: input.id, scope: scope.id,
        source: { hash: input.hash, name: scope.name } }, format);
      if (prepared === undefined) return undefined;
      const token = randomUUID();
      const until = Date.now() + 100;
      if (operation)
        tx.update(operations).set({ token, until }).where(eq(operations.input, input.id)).run();
      else
        tx.insert(operations).values({ input: input.id, format, due: now, token, until }).run();
      return { prepared, token };
    }, { behavior: 'immediate' });
  }
}`;

const workers = `export class Preparer {
  constructor(private readonly deps: { store: InputPort }) {}
  tick(lease, result) {
    return this.deps.store.complete(lease, result);
  }
}
export class Processor {
  constructor(private readonly deps: { store: OperationPort; reader: ReaderPort }) {}
  tick(now, format) {
    const lease = this.deps.store.lease(now, format);
    if (!lease) return false;
    this.advance(lease.prepared);
    return true;
  }
  private advance(input: unknown) { this.deps.reader.process(input); }
}
export class Reader { process(prepared: unknown) { return prepared; } }
interface InputPort { complete(lease: unknown, result: unknown): boolean }
interface OperationPort { lease(now: number, format: string): {prepared: unknown} | undefined }
interface ReaderPort { process(prepared: unknown): void }`;

const runtime = `import { InputStore } from './writer.js';
import { OperationStore } from './claimant.js';
import { Preparer, Processor, Reader } from './workers.js';
export function tick(db, reader, lease, result, now, format) {
  const worker = new Preparer({ store: new InputStore(db) });
  const prepared = worker.tick(lease, result);
  if (prepared || format === undefined) return false;
  return new Processor({ store: new OperationStore(db), reader: new Reader() }).tick(now, format);
}`;

class DependentClaimFixture {
  private constructor() {}

  public static files(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
  ): { readonly reader: PinnedSourceReader; readonly source: ReadonlyMap<string, Buffer> } {
    const source = new Map(
      Object.entries({
        'schema.ts': schema,
        'writer.ts': writer,
        'claimant.ts': claimant,
        'workers.ts': workers,
        'runtime.ts': runtime,
        ...overrides,
      }).map(([path, text]) => [path, Buffer.from(text)]),
    );
    const reader = { read: (_origin: typeof origin, path: string) => source.get(path) };
    return { reader, source };
  }

  public static proof(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
  ): WorkHandoffProof | undefined {
    const { reader } = DependentClaimFixture.files(overrides);
    const pinned = new PinnedEvidence(EvidenceRevisions.create(origin, []), reader);
    const lines = (path: string, startLine: number, endLine: number) =>
      pinned.locate(origin, path, { startLine, endLine });
    return new TypeScriptSqlHandoffs(origin, reader).handoff({
      write: lines('writer.ts', 5, 12),
      claim: lines('claimant.ts', 7, 16),
      dispatch: lines('runtime.ts', 4, 9),
      mediator: lines('schema.ts', 5, 9),
      consumer: lines('workers.ts', 9, 14),
    });
  }

  public static checkpointProof(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
  ): WorkHandoffProof | undefined {
    const { reader, source } = DependentClaimFixture.files({
      'schema.ts': checkpointSchema,
      'claimant.ts': checkpointStore,
      'workers.ts': checkpointWorker,
      ...overrides,
    });
    const pinned = new PinnedEvidence(EvidenceRevisions.create(origin, []), reader);
    const entire = (path: string) =>
      pinned.locate(origin, path, {
        startLine: 1,
        endLine: source.get(path)?.toString().split('\n').length ?? 0,
      });
    return new TypeScriptSqlHandoffs(origin, reader).handoff({
      write: entire('claimant.ts'),
      claim: entire('claimant.ts'),
      dispatch: entire('runtime.ts'),
      mediator: entire('schema.ts'),
      consumer: entire('workers.ts'),
    });
  }
}

describe('SQLite dependent work claims', () => {
  it('proves a ready input conditionally leases separate work for the same identity', () => {
    expect(DependentClaimFixture.proof()).toMatchObject({
      resource: 'input',
      keys: ['input_hash', 'input_id', 'scope_id'],
    });
  });

  it.each([
    {
      label: 'binds verification through the claimed worker and its private delegate',
      wiring: runtime,
      mechanisms: ['handoff', 'invocation', 'invocation'],
      contexts: 1,
    },
    {
      label: 'withholds verification implemented only in an unrelated worker invocation',
      wiring:
        runtime.replace('reader: new Reader()', 'reader') +
        '\nexport function anotherTick(db, now, format) {' +
        ' return new Processor({ store: new OperationStore(db), reader: new Reader() }).tick(now, format); }',
      mechanisms: ['handoff'],
      contexts: 0,
    },
  ])('$label', ({ wiring, mechanisms, contexts }) => {
    const { source, reader } = DependentClaimFixture.files({ 'runtime.ts': wiring });
    const startedAt = '2026-12-05T00:00:00.000Z';
    const draft = new TypeScriptSirAnalysis().extract({
      origin,
      startedAt,
      files: [...source].map(([path, bytes]) => ({ path, bytes })),
    });
    const structure = draft.candidate();
    const lines = (path: string, startLine: number, endLine: number) => ({
      path,
      range: { kind: 'lines' as const, startLine, endLine },
    });
    const callable = (qualifiedSymbol: string, anchor: ReturnType<typeof lines>) => ({
      kind: 'source',
      anchor: { ...anchor, kind: 'callable', qualifiedSymbol },
    });
    const write = lines('writer.ts', 5, 12);
    const entry = lines('workers.ts', 3, 5);
    const dispatch = lines('runtime.ts', 4, 9);
    const consume = lines('workers.ts', 9, 14);
    const verify = lines('workers.ts', 17, 17);
    const callVerification = lines('workers.ts', 15, 15);
    const claim = lines('claimant.ts', 7, 16);
    const evidence = [write, dispatch, consume];
    const identity = {
      runId: 'offline/dependent-lease',
      federationSha256: structure.ontology.federationSha256,
    };
    const raw = Buffer.from(
      JSON.stringify({
        ...identity,
        version: 'narys-semantic-findings/v1',
        ontologySelection: [
          { module: 'background_work_and_events', applicability: 'applicable', evidence },
        ],
        findings: [
          {
            kind: 'qualified-relationship',
            id: 'admit',
            basis: 'inferred',
            evidence,
            relationship: {
              kind: 'static-work-handoff',
              producer: callable('InputStore.complete', write),
              consumer: callable('Processor.tick', consume),
              mediator: lines('schema.ts', 5, 9),
              write,
              work: write,
              claim,
              dispatch,
              correlation: [{ producer: write, consumer: claim }],
              eligibility: [claim],
            },
          },
          {
            kind: 'workflow',
            id: 'process',
            basis: 'inferred',
            name: 'Process input',
            objective: 'Process the checked input',
            evidence,
            entries: ['prepare'],
            steps: [
              {
                id: 'prepare',
                name: 'Complete preparation',
                participant: callable('Preparer.tick', entry),
                occurrence: entry,
              },
              {
                id: 'lease',
                name: 'Lease operation',
                participant: callable('Processor.tick', consume),
                occurrence: consume,
              },
              {
                id: 'verify',
                name: 'Verify the prepared input',
                participant: callable('Reader.process', verify),
                occurrence: verify,
              },
            ],
            transitions: [
              {
                from: 'lease',
                to: 'verify',
                basis: 'source-supported',
                evidence: [verify, callVerification],
                progression: {
                  kind: 'invocation',
                  witness: { ...callVerification, kind: 'invocation' },
                },
              },
              {
                from: 'prepare',
                to: 'lease',
                basis: 'inferred',
                evidence,
                progression: { kind: 'handoff', witness: { kind: 'finding', id: 'admit' } },
                conditions: [lines('runtime.ts', 6, 8), claim],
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
    expect(result.dispositions.map(({ status }) => status)).toEqual(['bound', 'bound']);
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    const outcomes = snapshot.records.filter(
      (record) => record.kind === RecordKinds.WorkflowTransition,
    );
    const edge = outcomes.find(({ progressionKind }) => progressionKind === 'handoff');
    expect(outcomes.map(({ progressionKind }) => progressionKind).sort()).toEqual(mechanisms);
    expect(outcomes.filter(({ contextId }) => contextId !== undefined)).toHaveLength(contexts);
    expect(
      snapshot.records.some(
        (r) =>
          r.kind === RecordKinds.SourceSpan &&
          r.path === 'runtime.ts' &&
          r.startLine === 7 &&
          r.endLine === 7 &&
          edge?.conditionEvidenceIds.includes(r.id),
      ),
    ).toBe(true);
  });

  it.each([
    [
      'new lease for unrelated input',
      {
        'claimant.ts': claimant.replace(
          'input: input.id, format, due',
          'input: scope.id, format, due',
        ),
      },
    ],
    [
      'expired lease test removed',
      {
        'claimant.ts': claimant.replace(
          'or(isNull(operations.until), lte(operations.until, now))',
          'isNull(operations.done)',
        ),
      },
    ],
    [
      'different pinned input in the recheck',
      { 'claimant.ts': claimant.replace('hash: input.hash, name', 'hash: scope.name, name') },
    ],
    [
      'source identity aliased after it is used',
      {
        'claimant.ts': claimant
          .replace(
            'source: { hash: input.hash, name: scope.name }',
            'source: { hash, name: scope.name }',
          )
          .replace(
            'format);\n      if (prepared',
            'format);\n      const { hash } = input;\n      if (prepared',
          ),
      },
    ],
    [
      'selected revision reassigned before recheck',
      {
        'claimant.ts': claimant.replace(
          'const { input, scope, operation } = selected;',
          'const { input, scope, operation } = selected; input.hash = scope.name;',
        ),
      },
    ],
    [
      'recheck drops the pinned revision predicate',
      {
        'writer.ts': writer.replace(
          ', eq(inputs.hash, item.source.hash),\n        eq(inputs.stage',
          ',\n        eq(inputs.stage',
        ),
      },
    ],
    [
      'writer sets an ineligible state',
      { 'writer.ts': writer.replace("state: 'ready', token", "state: 'failed', token") },
    ],
    [
      'consumer discards the claimed input',
      { 'workers.ts': workers.replace('this.advance(lease.prepared)', 'this.advance(undefined)') },
    ],
    [
      'lease from a different concrete adapter',
      { 'runtime.ts': runtime.replace('new OperationStore(db)', 'new UnknownStore(db)') },
    ],
    [
      'predicate import shadowed by a local helper',
      {
        'claimant.ts': claimant.replace(
          'const selected =',
          'const eq = () => false; const selected =',
        ),
      },
    ],
  ] as const)('withholds %s', (_description, overrides) => {
    expect(DependentClaimFixture.proof(overrides)).toBeUndefined();
  });
});

const checkpointSchema = schema.replace(
  "done: integer('done'),",
  "done: integer('done'), payload: text('saved_result'),",
);

const checkpointStore = claimant
  .replace('import { and, eq, isNull,', 'import { and, eq, gt, isNull,')
  .replace(
    'return { prepared, token };',
    'return { prepared, token, payload: operation?.payload ?? null };',
  )
  .replace(
    /\n}$/,
    `
  save(lease, payload, due) {
    return this.db.update(operations).set({ payload, due, token: null, until: null })
      .where(this.active(lease)).run().changes === 1;
  }
  private active(lease) {
    return and(eq(operations.input, lease.prepared.item.id),
      eq(operations.format, lease.prepared.item.format), eq(operations.token, lease.token),
      gt(operations.until, Date.now()), isNull(operations.done));
  }
}`,
  );

const checkpointWorker = workers.replace(
  '    this.advance(lease.prepared);\n    return true;',
  `    if (lease.payload === null)
      return this.deps.store.save(lease, this.deps.reader.process(lease.prepared), now);
    return this.deps.reader.publish(lease.prepared, lease.payload);`,
);

describe('SQLite checkpoint handoffs', () => {
  it('proves that a later lease dispatches the saved result for the same pinned work', () => {
    expect(DependentClaimFixture.checkpointProof()).toMatchObject({
      resource: 'operation',
      keys: ['input_hash', 'input_id', 'scope_id'],
    });
  });

  it('correlates checkpoint writes and reads through immutable aliases of the table', () => {
    const aliased = checkpointStore
      .replace(/export class[\s\S]+$/u, (body) => body.replaceAll('operations', 'pending'))
      .replace(
        'export class OperationStore',
        'const pending = workTable;\nexport class OperationStore',
      )
      .replace('operations, scopes', 'operations as workTable, scopes');
    expect(DependentClaimFixture.checkpointProof({ 'claimant.ts': aliased })).toMatchObject({
      resource: 'operation',
      keys: ['input_hash', 'input_id', 'scope_id'],
    });
    for (const invalid of [
      aliased.replace('const pending =', 'let pending ='),
      aliased.replace('const pending = workTable;', 'const pending = scopes;'),
      aliased.replace('const selected =', 'const pending = scopes;\n      const selected ='),
      aliased.replace('const pending = workTable;', 'const pending = pending;'),
    ]) {
      expect(DependentClaimFixture.checkpointProof({ 'claimant.ts': invalid })).toBeUndefined();
    }
  });

  it.each([
    [
      'a different identity',
      {
        'claimant.ts': checkpointStore.replace(
          'lease.prepared.item.id',
          'lease.prepared.item.scope',
        ),
      },
    ],
    [
      'an unrelated format',
      {
        'claimant.ts': checkpointStore.replace(
          'lease.prepared.item.format',
          'lease.prepared.item.source.hash',
        ),
      },
    ],
    [
      'a missing lease token in the write guard',
      { 'claimant.ts': checkpointStore.replace(' eq(operations.token, lease.token),', '') },
    ],
    [
      'an extra guard argument that can change the claimed identity',
      {
        'claimant.ts': checkpointStore.replace(
          'this.active(lease)',
          'this.active(lease, replaceIdentity(lease))',
        ),
      },
    ],
    [
      'a write that leaves the old lease active',
      {
        'claimant.ts': checkpointStore.replace(
          'token: null, until: null',
          'token: lease.token, until: null',
        ),
      },
    ],
    [
      'a result from a different selected row',
      { 'claimant.ts': checkpointStore.replace('operation?.payload', 'scope?.payload') },
    ],
    [
      'a worker overwriting the restored checkpoint',
      {
        'workers.ts': checkpointWorker.replace(
          'if (lease.payload === null)',
          'lease.payload = this.deps.reader.alternate(); if (lease.payload === null)',
        ),
      },
    ],
    [
      'a worker modifying the pinned identity before using the restore',
      {
        'workers.ts': checkpointWorker.replace(
          'if (lease.payload === null)',
          "lease.prepared.item.id = 'unrelated'; if (lease.payload === null)",
        ),
      },
    ],
    [
      'a worker saving a checkpoint after changing the claimed identity',
      {
        'workers.ts': checkpointWorker.replace(
          /if \(lease\.payload === null\)[\s\S]*?return this\.deps\.reader\.publish\(lease\.prepared, lease\.payload\);/u,
          `if (lease.payload !== null) return this.deps.reader.publish(lease.prepared, lease.payload);
    const item = lease.prepared.item;
    item.id = 'unrelated';
    return this.deps.store.save(lease, this.deps.reader.process(lease.prepared), now);`,
        ),
      },
    ],
    [
      'dispatch that ignores the saved result',
      {
        'workers.ts': checkpointWorker.replace(
          'lease.prepared, lease.payload',
          'lease.prepared, null',
        ),
      },
    ],
    [
      'a checkpoint save in a statically false branch',
      {
        'workers.ts': checkpointWorker.replace('if (lease.payload === null)', 'if (false)'),
      },
    ],
    [
      'a saved-result dispatch after an unconditional return',
      {
        'workers.ts': checkpointWorker.replace(
          'return this.deps.reader.publish(lease.prepared, lease.payload);',
          'return false;\n    return this.deps.reader.publish(lease.prepared, lease.payload);',
        ),
      },
    ],
    [
      'a saved-result dispatch on an unreachable short-circuit operand',
      {
        'workers.ts': checkpointWorker.replace(
          'return this.deps.reader.publish(lease.prepared, lease.payload);',
          'return false && this.deps.reader.publish(lease.prepared, lease.payload);',
        ),
      },
    ],
    [
      'a lease transaction after an unconditional return',
      {
        'claimant.ts': checkpointStore.replace(
          'return this.db.transaction((tx) => {',
          'return undefined;\n    return this.db.transaction((tx) => {',
        ),
      },
    ],
  ] as const)('withholds %s', (_description, overrides) => {
    expect(DependentClaimFixture.checkpointProof(overrides)).toBeUndefined();
  });
});
