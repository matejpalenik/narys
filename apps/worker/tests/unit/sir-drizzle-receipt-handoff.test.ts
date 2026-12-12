import type { WorkHandoffProof } from '../../src/feature/semantic-model/domain/workflow-evidence-policy';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';
import type { FindingSourceAnchor } from '../../src/feature/semantic-model/contract/semantic-findings-contract';
import { describe, expect, it } from 'vitest';
import { SemanticBindingService } from '../../src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../src/feature/semantic-model/contract/semantic-findings-contract';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirGraphIntegrity } from '@narys/semantic-model/domain/sir-graph-integrity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptSqlHandoffs } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sql-handoffs';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

const origin = { repository: 'fixture:receipts', revision: 'fixed' };
const schema = `import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
export const customers = sqliteTable('customer', {
  id: text('id').primaryKey(), version: integer('version').notNull(),
  target: text('target').notNull(), publication: text('publication'),
});
export const jobs = sqliteTable('job', {
  id: text('job_key').primaryKey(),
  customer: text('customer_key').notNull().references(() => customers.id),
  digest: text('target_digest').notNull(),
});
export const leases = sqliteTable('lease', {
  job: text('job').primaryKey().references(() => jobs.id),
  format: text('format').notNull(), token: text('token'), ends: integer('ends'), done: integer('done'),
});
export const positions = sqliteTable('position', {
  job: text('job').primaryKey().references(() => leases.job),
  cursor: text('cursor').notNull(),
});
export const receipts = sqliteTable('receipt', {
  id: text('id').primaryKey(),
  job: text('job').notNull().references(() => leases.job),
  subject: text('subject').notNull(), sequence: integer('sequence').notNull(),
  payload: text('payload').notNull(),
}, (table) => [uniqueIndex('position_key').on(table.job, table.subject, table.sequence)]);
export const applied = sqliteTable('applied', {
  job: text('job').primaryKey().references(() => leases.job),
  payload: text('payload').notNull(),
});`;

const writer = `import { and, eq, gt, isNull } from 'drizzle-orm';
import { customers, leases, receipts } from './schema';
import { Composer } from './reader';
export class Store {
  constructor(private readonly db) {}
  save({ lease, part, expected, body }) {
    const { subject } = lease.value;
    if (body.attempt.subject.key !== subject.key || body.attempt.subject.source.digest !== subject.source.digest) return false;
    return this.db.transaction((tx) => {
      const active = tx.select({ id: leases.job }).from(leases).where(this.active(lease)).get();
      if (!active) return false;
      const owner = tx.select({ version: customers.version, publication: customers.publication })
        .from(customers).where(eq(customers.id, subject.customer)).get();
      if (owner?.version !== lease.version || owner.publication !== null) return false;
      tx.insert(receipts).values({ id: body.id, job: subject.key, subject: part.id, sequence: expected.sequence, payload: body }).run();
      return true;
    }, { behavior: 'immediate' });
  }
  advance(...args) {
    return new Composer(this.db, (tx, lease) => this.current(tx, lease)).advance(...args);
  }
  private current(tx, lease) {
    return Boolean(tx.select({ id: leases.job }).from(leases)
      .innerJoin(customers, this.owner(lease)).where(this.active(lease)).get());
  }
  private owner(lease) {
    const { subject } = lease.value;
    return and(eq(customers.id, subject.customer), eq(customers.target, subject.source.digest),
      eq(customers.version, lease.version), isNull(customers.publication));
  }
  private active(lease) {
    return and(eq(leases.job, lease.value.subject.key), eq(leases.format, lease.value.format),
      eq(leases.token, lease.fence), gt(leases.ends, Date.now()), isNull(leases.done));
  }
}`;

const reader = `import { and, eq, gt, or } from 'drizzle-orm';
import { applied, positions, receipts } from './schema';
const state = positions;
const rows = receipts;
export class Composer {
  constructor(private readonly db, private readonly current) {}
  async advance(lease, protocol, now) {
    const { subject } = lease.value;
    const key = subject.key;
    const cursor = this.db.select({ value: state.cursor }).from(state)
      .where(eq(state.job, key)).get()?.value ?? { stage: 'read', subject: '', sequence: -1 };
    if (cursor.stage === 'read') {
      const row = this.db.select().from(rows).where(and(eq(rows.job, key),
        or(gt(rows.subject, cursor.subject), and(eq(rows.subject, cursor.subject), gt(rows.sequence, cursor.sequence)))))
        .orderBy(rows.subject, rows.sequence).limit(1).get();
      const value = row?.payload.records ? await protocol.decode?.(lease.value, row.payload.records) : undefined;
      this.write(lease, now, (tx) => {
        if (!row) return { stage: 'done' };
        if (value) this.apply(tx, key, value);
        return { stage: 'read', subject: row.subject, sequence: row.sequence };
      });
      return;
    }
  }
  private write(lease, now, apply) {
    this.db.transaction((tx) => {
      if (!this.current(tx, lease)) return;
      const next = apply(tx);
      if (next) tx.insert(state).values({ job: lease.value.subject.key, cursor: next })
        .onConflictDoUpdate({ target: state.job, set: { cursor: next } }).run();
    }, { behavior: 'immediate' });
  }
  private apply(tx, key, value) { tx.insert(applied).values({ job: key, payload: value }).run(); }
}`;

class ReceiptHandoffFixture {
  private constructor() {}

  public static fixture(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
  ): {
    readonly bytes: ReadonlyMap<string, Buffer>;
    readonly source: PinnedSourceReader;
    readonly anchor: (
      path: 'schema.ts' | 'writer.ts' | 'reader.ts',
      first: string,
      last?: string,
    ) => {
      readonly path: string;
      readonly range: Extract<FindingSourceAnchor['range'], { kind: 'lines' }>;
    };
  } {
    const files = { 'schema.ts': schema, 'writer.ts': writer, 'reader.ts': reader, ...overrides };
    const bytes = new Map(Object.entries(files).map(([path, text]) => [path, Buffer.from(text)]));
    const source = { read: (_origin: typeof origin, path: string) => bytes.get(path) };
    const anchor = (path: keyof typeof files, first: string, last?: string) => {
      const text = files[path].split('\n');
      const startLine = text.findIndex((line) => line.includes(first)) + 1;
      const endLine =
        last === undefined ? startLine : text.findIndex((line) => line.includes(last)) + 1;
      return { path, range: { kind: 'lines' as const, startLine, endLine } };
    };
    return { bytes, source, anchor };
  }

  public static proof(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
  ): WorkHandoffProof | undefined {
    const { source, anchor } = ReceiptHandoffFixture.fixture(overrides);
    const pinned = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
    const lines: (...input: Parameters<typeof anchor>) => ReturnType<typeof pinned.locate> = (
      ...input
    ) => {
      const { path, range } = anchor(...input);
      return pinned.locate(origin, path, range);
    };
    return new TypeScriptSqlHandoffs(origin, source).handoff({
      write: lines('writer.ts', 'tx.insert(receipts)'),
      mediator: lines('schema.ts', 'const receipts', "uniqueIndex('position_key')"),
      claim: lines('reader.ts', 'const row =', '.orderBy('),
      dispatch: lines('reader.ts', 'if (value) this.apply'),
      consumer: lines('reader.ts', 'async advance', 'private write'),
    });
  }

  public static continuation(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
    work = "stage: 'done', payload: cursor.payload };",
  ): WorkHandoffProof | undefined {
    const { source, anchor } = ReceiptHandoffFixture.fixture({
      'schema.ts': cursorSchema,
      'reader.ts': phasedReader,
      ...overrides,
    });
    const pinned = new PinnedEvidence(EvidenceRevisions.create(origin, []), source);
    const lines = (...input: Parameters<typeof anchor>) => {
      const { path, range } = anchor(...input);
      return pinned.locate(origin, path, range);
    };
    return new TypeScriptSqlHandoffs(origin, source).handoff({
      write: lines('reader.ts', 'tx.insert(state)', '.onConflictDoUpdate('),
      claim: lines('reader.ts', 'const cursor =', '.get()?.value'),
      mediator: lines('schema.ts', 'const positions', 'const receipts'),
      dispatch: lines('writer.ts', 'return new Composer'),
      consumer: lines('reader.ts', 'async advance', 'private project'),
      work: lines('reader.ts', work),
    });
  }
}

describe('SQLite ordered receipt handoffs', () => {
  it('binds a fenced receipt write to its ordered consumption and application', () => {
    expect(ReceiptHandoffFixture.proof()).toMatchObject({
      resource: 'receipt',
      keys: ['customer_key', 'job', 'sequence', 'subject', 'target_digest'],
      dispatch: { path: 'reader.ts', range: { startLine: 19 } },
    });
  });

  it('requires the receipt value to reach the delegated write without replacement', () => {
    const delegated = reader.replace(
      'tx.insert(applied).values({ job: key, payload: value }).run(); }',
      'for (const item of value.entries) this.persist(tx, key, item); }\n' +
        '  private persist(tx, key, item) { tx.insert(applied).values({ job: key, payload: item }).run(); }',
    );
    expect(ReceiptHandoffFixture.proof({ 'reader.ts': delegated })?.resource).toBe('receipt');
    expect(
      ReceiptHandoffFixture.proof({
        'reader.ts': delegated.replace(
          'for (const item of value.entries)',
          'value.entries = replacement; for (const item of value.entries)',
        ),
      }),
    ).toBeUndefined();
  });

  it('uses the enclosing admission and exact claim as the canonical workflow witness', () => {
    const { bytes, source, anchor } = ReceiptHandoffFixture.fixture();
    const startedAt = '2026-12-05T00:00:00.000Z';
    const structure = new TypeScriptSirAnalysis()
      .extract({
        origin,
        startedAt,
        files: [...bytes].map(([path, value]) => ({ path, bytes: value })),
      })
      .candidate();
    const write = anchor('writer.ts', 'tx.insert(receipts)');
    const claim = anchor('reader.ts', 'const row =', '.orderBy(');
    const dispatch = anchor('reader.ts', 'if (value) this.apply');
    const producer = {
      kind: 'source',
      anchor: {
        ...anchor('writer.ts', 'save({', '  advance('),
        kind: 'callable',
        qualifiedSymbol: 'Store.save',
      },
    };
    const consumer = {
      kind: 'source',
      anchor: {
        ...anchor('reader.ts', 'async advance', 'private write'),
        kind: 'callable',
        qualifiedSymbol: 'Composer.advance',
      },
    };
    const evidence = [write, claim, dispatch];
    const identity = {
      runId: 'offline/receipts',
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
            id: 'receipt',
            kind: 'qualified-relationship',
            basis: 'inferred',
            evidence,
            relationship: {
              kind: 'static-work-handoff',
              producer,
              consumer,
              work: write,
              write,
              claim,
              dispatch,
              mediator: anchor('schema.ts', 'const receipts', "uniqueIndex('position_key')"),
              correlation: [{ producer: write, consumer: claim }],
            },
          },
          {
            id: 'apply-receipt',
            kind: 'workflow',
            basis: 'inferred',
            evidence,
            name: 'Apply a receipt',
            objective: 'Persist a receipt and apply its payload.',
            entries: ['save'],
            steps: [
              { id: 'save', name: 'Save a receipt', participant: producer, occurrence: write },
              {
                id: 'apply',
                name: 'Apply the next receipt',
                participant: consumer,
                occurrence: claim,
              },
            ],
            transitions: [
              {
                from: 'save',
                to: 'apply',
                basis: 'inferred',
                evidence,
                progression: { kind: 'handoff', witness: { kind: 'finding', id: 'receipt' } },
              },
            ],
          },
        ],
      }),
    );
    const result = new SemanticBindingService({
      origin,
      structure,
      source,
      workflowEvidence: new TypeScriptSqlHandoffs(origin, source),
      producer: {
        id: 'receipt-fixture',
        producer: 'fixture',
        producerVersion: '1',
        startedAt,
        inputSha256: CanonicalIdentity.sha256(raw),
      },
    }).bind(SemanticFindingsContract.decode(raw, identity));
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    expect(result.dispositions.map(({ status }) => status)).toEqual(['bound', 'bound']);
    expect(
      snapshot.records.find(({ kind }) => kind === RecordKinds.WorkflowTransition),
    ).toMatchObject({
      progressionKind: 'handoff',
      basis: 'inferred',
      witnessId: snapshot.records.find(
        ({ kind }) => kind === 'background_work_and_events.StaticWorkHandoff',
      )?.id,
    });
  }, 15_000);

  it.each([
    [
      'a partition picked independently',
      'reader.ts',
      'eq(rows.job, key)',
      'eq(rows.job, alternate)',
    ],
    [
      'a checkpoint read from another partition',
      'reader.ts',
      'eq(state.job, key)',
      'eq(state.job, other)',
    ],
    [
      'nonunique cursor keys',
      'schema.ts',
      '.on(table.job, table.subject, table.sequence)',
      '.on(table.job, table.subject, table.sequence, table.id)',
    ],
    [
      'a different order from the keyset filter',
      'reader.ts',
      '.orderBy(rows.subject, rows.sequence)',
      '.orderBy(rows.sequence, rows.subject)',
    ],
    [
      'a sibling payload',
      'reader.ts',
      'lease.value, row.payload.records',
      'lease.value, alternate.payload.records',
    ],
    [
      'a replacement in place of the decoded payload',
      'reader.ts',
      'this.apply(tx, key, value)',
      'this.apply(tx, key, other)',
    ],
    [
      'a different transaction handle',
      'reader.ts',
      'this.apply(tx, key, value)',
      'this.apply(outside, key, value)',
    ],
    [
      'a report instead of a persistent effect',
      'reader.ts',
      'tx.insert(applied).values({ job: key, payload: value }).run()',
      'console.log(key, value)',
    ],
    [
      'an unrelated payload in the persistence effect',
      'reader.ts',
      'job: key, payload: value',
      'job: key, payload: latest',
    ],
    [
      'a renamed partition after selection',
      'reader.ts',
      'const value = row?',
      'lease.value.subject.key = replacement;\n      const value = row?',
    ],
    [
      'a mutation through a destructured lease alias',
      'reader.ts',
      'const value = row?',
      'subject.key = replacement;\n      const value = row?',
    ],
    [
      'a cursor mutation before filtering',
      'reader.ts',
      "if (cursor.stage === 'read') {",
      "if (cursor.stage === 'read') {\n      cursor.sequence = unrelated;",
    ],
    [
      'a later duplicate receipt cursor',
      'reader.ts',
      'sequence: row.sequence',
      'sequence: row.sequence + 1',
    ],
    [
      'a cursor advance in a different partition',
      'reader.ts',
      'job: lease.value.subject.key',
      'job: lease.value.subject.other',
    ],
    [
      'a cursor advance overwritten on conflict',
      'reader.ts',
      'set: { cursor: next }',
      'set: { cursor: replacement }',
    ],
    [
      'a callback invoked with another lease',
      'reader.ts',
      'this.current(tx, lease)',
      'this.current(tx, earlier)',
    ],
    ['a callback with no expiry check', 'writer.ts', 'gt(leases.ends, Date.now()), ', ''],
    ['a changed writer run identity', 'writer.ts', 'job: subject.key', 'job: subject.other'],
    [
      'a changed writer run after fencing',
      'writer.ts',
      'tx.insert(receipts)',
      'subject.key = alternate;\n      tx.insert(receipts)',
    ],
    [
      'a receipt writer using a different database',
      'writer.ts',
      'return this.db.transaction',
      'return this.replica.transaction',
    ],
  ])('withholds the edge for %s', (_label, path, before, after) => {
    const base = { 'schema.ts': schema, 'writer.ts': writer, 'reader.ts': reader };
    const key = path as keyof typeof base;
    expect(
      ReceiptHandoffFixture.proof({ [key]: base[key].replace(before, after) }),
    ).toBeUndefined();
  });
});

const cursorSchema = schema.replace(
  "ends: integer('ends'), done: integer('done'),",
  "ends: integer('ends'), done: integer('done'), due: integer('due').notNull(),",
);
const jsonCursorSchema = cursorSchema.replace(
  "text('cursor').notNull()",
  "text('cursor', { mode: 'json' }).notNull()",
);
const advancedReceipt = "return { stage: 'read', subject: row.subject";
const phasedReader = reader
  .replace(
    'import { applied, positions, receipts }',
    'import { applied, leases, positions, receipts }',
  )
  .replace("if (!row) return { stage: 'done' };", "if (!row) return { stage: 'validate' };")
  .replace(
    '    }\n  }\n  private write',
    `    }
    this.write(lease, now, (tx) => this.project(tx, lease, cursor));
  }
  private project(tx, lease, cursor) {
    const key = lease.value.subject.key;
    switch (cursor.stage) {
      case 'validate':
        return { stage: 'done', payload: cursor.payload };
      case 'done':
        if (cursor.payload) {
          tx.insert(applied).values({ job: key, payload: cursor.payload }).run();
        }
        return null;
    }
  }
  private write`,
  )
  .replace(
    '.onConflictDoUpdate({ target: state.job, set: { cursor: next } }).run();',
    `.onConflictDoUpdate({ target: state.job, set: { cursor: next } }).run();
      tx.update(leases).set({ token: null, ends: null, due: now })
        .where(eq(leases.job, lease.value.subject.key)).run();`,
  );

const stagedReader = phasedReader
  .replace("if (!row) return { stage: 'validate' };", "if (!row) return { stage: 'plan' };")
  .replace(
    "      case 'validate':",
    `      case 'plan':
        return { stage: 'arrange', payload: cursor.payload };
      case 'arrange': {
        if (!cursor.pending) return { stage: 'validate', payload: cursor.payload };
        return { ...cursor, pending: cursor.pending - 1 };
      }
      case 'validate':`,
  );

const delegatedSchema =
  cursorSchema +
  `
export const endpoints = sqliteTable('endpoint', {
  job: text('job').notNull().references(() => leases.job),
  kind: text('kind').notNull(), id: text('id').notNull(),
}, (table) => [uniqueIndex('endpoint_position').on(table.job, table.kind, table.id)]);`;

const delegatedReader = phasedReader
  .replace('import { applied, leases', 'import { applied, endpoints, leases')
  .replace(
    "if (!row) return { stage: 'validate' };",
    "if (!row) return { stage: 'join', after: '', payload: cursor.payload };",
  )
  .replace(
    '    this.write(lease, now, (tx) => this.project(tx, lease, cursor));',
    `    if (cursor.stage === 'join') {
      await this.join(lease, cursor, now);
      return;
    }
    this.write(lease, now, (tx) => this.project(tx, lease, cursor));`,
  )
  .replace(
    '  private project',
    `  private async join(lease, cursor, now) {
    const key = lease.value.subject.key;
    const candidate = this.db.select().from(endpoints).where(and(
      eq(endpoints.job, key), eq(endpoints.kind, 'call'), gt(endpoints.id, cursor.after),
    )).orderBy(endpoints.id).limit(1).get();
    if (!candidate) {
      this.write(lease, now, () => ({ stage: 'validate', payload: cursor.payload }));
      return;
    }
    this.write(lease, now, () => ({ ...cursor, after: candidate.id }));
  }
  private project`,
  );

describe('SQLite persisted cursor continuations', () => {
  it('correlates a saved phase with the later fenced read and its durable handler', () => {
    expect(ReceiptHandoffFixture.continuation()).toMatchObject({
      resource: 'position',
      keys: ['customer_key', 'job', 'target_digest'],
      discriminator: ["stage='done'"],
      claim: { path: 'reader.ts' },
      dispatch: { path: 'reader.ts' },
    });
  });

  it('correlates a saved receipt position with a later read in the same phase', () => {
    expect(
      ReceiptHandoffFixture.continuation({ 'schema.ts': jsonCursorSchema }, advancedReceipt),
    ).toMatchObject({
      resource: 'position',
      keys: ['customer_key', 'job', 'sequence', 'subject', 'target_digest'],
      discriminator: ["stage='read'"],
      claim: { path: 'reader.ts' },
      dispatch: { path: 'reader.ts' },
    });
  });

  it.each([
    [
      'the saved ordinal comes from the previous cursor',
      'sequence: row.sequence',
      'sequence: cursor.sequence',
    ],
    [
      'the next receipt query can reselect the saved position',
      'gt(rows.sequence, cursor.sequence)',
      'gte(rows.sequence, cursor.sequence)',
    ],
    [
      'a selected payload is reported instead of applied',
      'this.apply(tx, key, value)',
      'console.log(value)',
    ],
    [
      'the commit and workspace lease is retained',
      'token: null, ends: null',
      'token: lease.fence, ends: null',
    ],
    [
      'the resumed position is read for another run',
      'eq(state.job, key)',
      'eq(state.job, replacement)',
    ],
  ])('withholds the receipt continuation when %s', (_case, before, after) => {
    const sources = {
      'schema.ts': jsonCursorSchema,
      'reader.ts': phasedReader.replace(before, after),
    };
    expect(ReceiptHandoffFixture.continuation(sources, advancedReceipt)).toBeUndefined();
  });

  it('requires a cursor column that round-trips the saved object', () => {
    expect(
      ReceiptHandoffFixture.continuation({ 'schema.ts': cursorSchema }, advancedReceipt),
    ).toBeUndefined();
  });

  it.each(["stage: 'arrange'", "stage: 'validate', payload:"])(
    'recognizes %s as a useful intermediate continuation under the same stored cursor',
    (work) => {
      const observed = ReceiptHandoffFixture.continuation({ 'reader.ts': stagedReader }, work);
      expect(observed?.discriminator).toEqual([
        work.includes('arrange') ? "stage='arrange'" : "stage='validate'",
      ]);
      expect(observed?.dispatchConditions?.length).toBeGreaterThanOrEqual(2);
    },
  );

  it.each([
    ['never advances', 'if (!cursor.pending) return', 'if (false) return'],
    ['produces an unhandled phase', "stage: 'validate', payload:", "stage: 'discarded', payload:"],
    ['just polls the same phase', "stage: 'validate', payload:", "stage: 'arrange', payload:"],
  ])('withholds the intermediate handoff when its handler %s', (_case, before, after) => {
    expect(
      ReceiptHandoffFixture.continuation(
        { 'reader.ts': stagedReader.replace(before, after) },
        "return { stage: 'arrange', payload:",
      ),
    ).toBeUndefined();
  });

  it.each([
    ["stage: 'join', after:", "stage='join'"],
    ["stage: 'validate', payload:", "stage='validate'"],
  ])('links the separate callback that saves %s under the same run', (anchor, phase) => {
    const proof = ReceiptHandoffFixture.continuation(
      { 'schema.ts': delegatedSchema, 'reader.ts': delegatedReader },
      anchor,
    );
    expect(proof).toMatchObject({
      resource: 'position',
      discriminator: [phase],
      keys: ['customer_key', 'job', 'target_digest'],
    });
  });

  it.each([
    [
      'the phase dispatch replaces the cursor',
      'this.join(lease, cursor, now)',
      'this.join(lease, other, now)',
    ],
    [
      'the phase dispatch uses another lease',
      'this.join(lease, cursor, now)',
      'this.join(other, cursor, now)',
    ],
    [
      'the delegated query checks another run',
      'eq(endpoints.job, key)',
      'eq(endpoints.job, other)',
    ],
    [
      'the delegated query ignores the saved position',
      'gt(endpoints.id, cursor.after)',
      'gt(endpoints.id, elsewhere)',
    ],
    [
      'the successor is saved on a different lease',
      "this.write(lease, now, () => ({ stage: 'validate'",
      "this.write(other, now, () => ({ stage: 'validate'",
    ],
    ['the successor guard is unrelated to the read', 'if (!candidate)', 'if (!other)'],
  ])('withholds both delegated handoffs when %s', (_case, before, after) => {
    const code = delegatedReader.replace(before, after);
    const sources = { 'schema.ts': delegatedSchema, 'reader.ts': code };
    expect(ReceiptHandoffFixture.continuation(sources, "stage: 'join', after:")).toBeUndefined();
    expect(
      ReceiptHandoffFixture.continuation(sources, "stage: 'validate', payload:"),
    ).toBeUndefined();
  });

  it('requires the delegated keyset to be unique within its selected run and category', () => {
    const nonUnique = delegatedSchema.replace(
      "uniqueIndex('endpoint_position').on(table.job, table.kind, table.id)",
      "uniqueIndex('endpoint_position').on(table.job, table.kind, table.id, table.other)",
    );
    expect(
      ReceiptHandoffFixture.continuation(
        { 'schema.ts': nonUnique, 'reader.ts': delegatedReader },
        "stage: 'join', after:",
      ),
    ).toBeUndefined();
  });

  it('requires the initial persisted state to supply the delegated query position', () => {
    const sources = {
      'schema.ts': delegatedSchema,
      'reader.ts': delegatedReader.replace("stage: 'join', after:", "stage: 'join', ignored:"),
    };
    expect(ReceiptHandoffFixture.continuation(sources, "stage: 'join', ignored:")).toBeUndefined();
  });

  it('withholds a delegated read and write after unconditional return', () => {
    const sources = {
      'schema.ts': delegatedSchema,
      'reader.ts': delegatedReader.replace(
        '    const candidate = this.db.select()',
        '    return;\n    const candidate = this.db.select()',
      ),
    };
    expect(ReceiptHandoffFixture.continuation(sources, "stage: 'join', after:")).toBeUndefined();
    expect(
      ReceiptHandoffFixture.continuation(sources, "stage: 'validate', payload:"),
    ).toBeUndefined();
  });

  it('connects receipt resumption, delegated selection, and the shared switch in canonical SIR', () => {
    const { bytes, source, anchor } = ReceiptHandoffFixture.fixture({
      'schema.ts': delegatedSchema.replace(
        "text('cursor').notNull()",
        "text('cursor', { mode: 'json' }).notNull()",
      ),
      'reader.ts': delegatedReader,
    });
    const startedAt = '2026-12-05T00:00:00.000Z';
    const structure = new TypeScriptSirAnalysis()
      .extract({
        origin,
        startedAt,
        files: [...bytes].map(([path, value]) => ({ path, bytes: value })),
      })
      .candidate();
    const callable = (method: string, start: string, end: string) => ({
      kind: 'source',
      anchor: {
        ...anchor('reader.ts', start, end),
        kind: 'callable',
        qualifiedSymbol: `Composer.${method}`,
      },
    });
    const write = anchor('reader.ts', 'tx.insert(state)', '.onConflictDoUpdate(');
    const claim = anchor('reader.ts', 'const cursor =', '.get()?.value');
    const dispatch = anchor('writer.ts', 'return new Composer');
    const evidence = [write, claim, dispatch];
    const producer = callable('write', 'private write', 'private apply');
    const consumer = callable('advance', 'async advance', 'private async join');
    const join = callable('join', 'private async join', 'private project');
    const project = callable('project', 'private project', 'private write');
    const receiptWrite = anchor('writer.ts', 'tx.insert(receipts)');
    const receiptClaim = anchor('reader.ts', 'const row =', '.orderBy(');
    const receiptDispatch = anchor('reader.ts', 'if (value) this.apply');
    const save = {
      id: 'save',
      name: 'Write the receipt under a lease',
      participant: {
        kind: 'source',
        anchor: {
          ...anchor('writer.ts', 'save({', 'advance(...args)'),
          kind: 'callable',
          qualifiedSymbol: 'Store.save',
        },
      },
      occurrence: receiptWrite,
    };
    const apply = {
      id: 'apply',
      name: 'Apply the receipt and advance its position',
      participant: consumer,
      occurrence: anchor('reader.ts', advancedReceipt),
    };
    const read = {
      id: 'read',
      name: 'Finish receipt selection',
      participant: consumer,
      occurrence: anchor('reader.ts', "stage: 'join', after:"),
    };
    const select = {
      id: 'join',
      name: 'Finish delegated selection',
      participant: join,
      occurrence: anchor('reader.ts', "stage: 'validate', payload:"),
    };
    const validate = {
      id: 'validate',
      name: 'Finish validation',
      participant: project,
      occurrence: anchor('reader.ts', "stage: 'done', payload:"),
    };
    const done = {
      id: 'done',
      name: 'Apply the saved payload',
      participant: project,
      occurrence: anchor(
        'reader.ts',
        'tx.insert(applied).values({ job: key, payload: cursor.payload })',
      ),
    };
    const steps = [
      save,
      apply,
      read,
      select,
      validate,
      done,
      {
        id: 'another',
        name: 'Advance the selection without finishing',
        participant: join,
        occurrence: anchor('reader.ts', 'after: candidate.id'),
      },
      {
        id: 'within-callback',
        name: 'Reach an unrelated occurrence within the receipt callback',
        participant: consumer,
        occurrence: receiptDispatch,
      },
    ];
    const links = [
      [save, apply],
      [apply, apply],
      [apply, read],
      [read, select],
      [select, validate],
      [validate, done],
    ] as const;
    const findings = [
      {
        id: 'cursor-receipt',
        kind: 'qualified-relationship',
        basis: 'inferred',
        evidence: [receiptWrite, receiptClaim, receiptDispatch],
        relationship: {
          kind: 'static-work-handoff',
          producer: save.participant,
          consumer,
          work: receiptWrite,
          write: receiptWrite,
          claim: receiptClaim,
          dispatch: receiptDispatch,
          mediator: anchor('schema.ts', 'const receipts', "uniqueIndex('position_key')"),
          correlation: [{ producer: receiptWrite, consumer: receiptClaim }],
        },
      },
      ...(
        [
          ['resumption', apply],
          ['join', read],
          ['validate', select],
          ['done', validate],
        ] as const
      ).map(([witness, from]) => ({
        id: `cursor-${witness}`,
        kind: 'qualified-relationship',
        basis: 'inferred',
        evidence: [...evidence, from.occurrence],
        relationship: {
          kind: 'static-work-handoff',
          producer,
          consumer,
          work: from.occurrence,
          write,
          claim,
          dispatch,
          mediator: anchor('schema.ts', 'const positions', 'const receipts'),
          correlation: [{ producer: write, consumer: claim }],
        },
      })),
    ];
    const progression = (from: string, to: string, witness: string) => ({
      from,
      to,
      basis: 'inferred',
      evidence: [write],
      progression: { kind: 'handoff', witness: { kind: 'finding', id: `cursor-${witness}` } },
    });
    const identity = {
      runId: 'offline/separate-cursor-callbacks',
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
          ...findings,
          {
            id: 'workflow',
            kind: 'workflow',
            name: 'Finish ordered work',
            objective: 'Publish only after the ordered work is finished.',
            basis: 'inferred',
            evidence,
            entries: ['save'],
            steps,
            transitions: [
              progression('save', 'apply', 'receipt'),
              progression('apply', 'apply', 'resumption'),
              progression('apply', 'read', 'resumption'),
              progression('read', 'join', 'join'),
              progression('join', 'validate', 'validate'),
              progression('validate', 'done', 'done'),
              progression('another', 'validate', 'validate'),
              progression('read', 'another', 'join'),
              progression('read', 'apply', 'resumption'),
              progression('apply', 'join', 'resumption'),
              progression('apply', 'within-callback', 'resumption'),
            ],
          },
        ],
      }),
    );
    const policy = new TypeScriptSqlHandoffs(origin, source);
    const bind = (workflowEvidence: Pick<TypeScriptSqlHandoffs, 'handoff'>) =>
      new SemanticBindingService({
        origin,
        source,
        structure,
        workflowEvidence,
        producer: {
          id: 'delegated-cursor-chain',
          producer: 'fixture',
          producerVersion: '1',
          startedAt,
          inputSha256: CanonicalIdentity.sha256(raw),
        },
      }).bind(SemanticFindingsContract.decode(raw, identity));
    const result = bind(policy);
    expect(result.dispositions.map(({ status }) => status)).toEqual([
      'bound',
      'bound',
      'bound',
      'bound',
      'bound',
      'bound',
    ]);
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    const records = new Map(snapshot.records.map((record) => [record.id, record]));
    const progressionRecords = snapshot.records.flatMap((record) =>
      record.kind === RecordKinds.WorkflowTransition
        ? [
            [
              records.get(record.fromStepId)?.descriptiveName,
              records.get(record.toStepId)?.descriptiveName,
            ],
          ]
        : [],
    );
    expect(progressionRecords).toHaveLength(links.length);
    expect(progressionRecords).toEqual(
      expect.arrayContaining(links.map(([from, to]) => [from.name, to.name])),
    );
    new SirGraphIntegrity(records).verify(snapshot);

    const mismatched = bind({
      handoff: (input) => {
        const proof = policy.handoff(input);
        const scheduled = proof?.scheduledContinuation;
        if (scheduled === undefined || proof === undefined) return proof;
        return {
          ...proof,
          scheduledContinuation: {
            ...scheduled,
            producer: { ...scheduled.producer, ingress: scheduled.receiver.ingress },
          },
        };
      },
    });
    expect(mismatched.dispositions.filter(({ status }) => status === 'withheld')).toEqual([
      {
        id: 'cursor-join',
        status: 'withheld',
        reason: 'work-handoff-callback-dispatch-not-established',
      },
      {
        id: 'cursor-validate',
        status: 'withheld',
        reason: 'work-handoff-callback-dispatch-not-established',
      },
    ]);
    const misplaced = bind({
      handoff: (input) => {
        const proof = policy.handoff(input);
        const scheduled = proof?.scheduledContinuation;
        if (
          proof === undefined ||
          scheduled === undefined ||
          proof.discriminator[0] !== "stage='read'"
        )
          return proof;
        return {
          ...proof,
          scheduledContinuation: {
            ...scheduled,
            consumed: [...scheduled.consumed, anchor('reader.ts', 'await this.join(')],
          },
        };
      },
    });
    expect(misplaced.dispositions).toContainEqual({
      id: 'cursor-resumption',
      status: 'withheld',
      reason: 'workflow-occurrence-not-linked-to-participant',
    });
  }, 15_000);

  it('connects successive cursor outcomes without borrowing another phase in the same handler', () => {
    const branchingReader = stagedReader.replace(
      "return { stage: 'arrange', payload: cursor.payload };",
      `return cursor.ready
          ? { stage: 'arrange', payload: cursor.payload }
          : { stage: 'skipped', payload: cursor.payload };`,
    );
    const { bytes, source, anchor } = ReceiptHandoffFixture.fixture({
      'schema.ts': cursorSchema,
      'reader.ts': branchingReader,
    });
    const startedAt = '2026-12-05T00:00:00.000Z';
    const structure = new TypeScriptSirAnalysis()
      .extract({
        origin,
        startedAt,
        files: [...bytes].map(([path, value]) => ({ path, bytes: value })),
      })
      .candidate();
    const write = anchor('reader.ts', 'tx.insert(state)', '.onConflictDoUpdate(');
    const claim = anchor('reader.ts', 'const cursor =', '.get()?.value');
    const dispatch = anchor('writer.ts', 'return new Composer');
    const evidence = [write, claim, dispatch];
    const callable = (qualifiedSymbol: string, start: string, end: string) => ({
      kind: 'source',
      anchor: { ...anchor('reader.ts', start, end), kind: 'callable', qualifiedSymbol },
    });
    const producer = callable('Composer.write', 'private write', 'private apply');
    const consumer = callable('Composer.advance', 'async advance', 'private project');
    const participant = callable('Composer.project', 'private project', 'private write');
    const plan = anchor('reader.ts', "? { stage: 'arrange', payload:");
    const skipped = anchor('reader.ts', ": { stage: 'skipped', payload:");
    const arrange = anchor('reader.ts', "return { stage: 'validate', payload:");
    const validate = anchor('reader.ts', "return { stage: 'done', payload:");
    const done = anchor(
      'reader.ts',
      'tx.insert(applied).values({ job: key, payload: cursor.payload })',
    );
    const handoff = (phase: string, work: typeof write) => ({
      id: `cursor-${phase}`,
      kind: 'qualified-relationship',
      basis: 'inferred',
      evidence: [...evidence, work],
      relationship: {
        kind: 'static-work-handoff',
        producer,
        consumer,
        work,
        write,
        claim,
        dispatch,
        mediator: anchor('schema.ts', 'const positions', 'const receipts'),
        eligibility: [anchor('reader.ts', `case '${phase}':`)],
        correlation: [{ producer: write, consumer: claim }],
      },
    });
    const transition = (from: string, to: string, phase: string, occurrence: typeof write) => ({
      from,
      to,
      basis: 'inferred',
      evidence: [occurrence],
      progression: { kind: 'handoff', witness: { kind: 'finding', id: `cursor-${phase}` } },
    });
    const steps = [
      { id: 'plan', name: 'Write the arrangement phase', occurrence: plan },
      { id: 'arrange', name: 'Write the validation phase', occurrence: arrange },
      { id: 'validate', name: 'Write the terminal phase', occurrence: validate },
      { id: 'done', name: 'Apply the saved payload', occurrence: done },
      { id: 'skipped', name: 'Skip arrangement', occurrence: skipped },
    ].map((step) => ({ ...step, participant }));
    const identity = {
      runId: 'offline/cursor-chain',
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
          handoff('arrange', plan),
          handoff('validate', arrange),
          handoff('done', validate),
          {
            id: 'ordered-work',
            kind: 'workflow',
            basis: 'inferred',
            evidence,
            name: 'Arrange, validate and apply work',
            objective: 'Apply the payload after the earlier phases.',
            entries: ['plan'],
            steps,
            transitions: [
              transition('plan', 'arrange', 'arrange', plan),
              transition('arrange', 'validate', 'validate', arrange),
              transition('validate', 'done', 'done', validate),
              transition('plan', 'done', 'arrange', done),
              transition('validate', 'arrange', 'arrange', validate),
              transition('skipped', 'arrange', 'arrange', skipped),
            ],
          },
        ],
      }),
    );
    const result = new SemanticBindingService({
      origin,
      source,
      structure,
      workflowEvidence: new TypeScriptSqlHandoffs(origin, source),
      producer: {
        id: 'cursor-chain',
        producer: 'fixture',
        producerVersion: '1',
        startedAt,
        inputSha256: CanonicalIdentity.sha256(raw),
      },
    }).bind(SemanticFindingsContract.decode(raw, identity));
    const snapshot = new SirSnapshotSchema().payload(result.draft.candidate());
    const records = new Map(snapshot.records.map((record) => [record.id, record]));
    const accepted = snapshot.records.flatMap((record) =>
      record.kind === RecordKinds.WorkflowTransition
        ? [
            [
              records.get(record.fromStepId)?.descriptiveName,
              records.get(record.toStepId)?.descriptiveName,
            ],
          ]
        : [],
    );
    expect(accepted).toHaveLength(3);
    expect(accepted).toEqual(
      expect.arrayContaining([
        [steps[0]?.name, steps[1]?.name],
        [steps[1]?.name, steps[2]?.name],
        [steps[2]?.name, steps[3]?.name],
      ]),
    );
    expect(
      snapshot.records.filter(
        (record) =>
          record.kind === RecordKinds.AnalysisGap &&
          record.reason === 'workflow-qualified-witness-not-established',
      ),
    ).toHaveLength(3);
    new SirGraphIntegrity(records).verify(snapshot);
  }, 15_000);

  it('admits progression only under the writer context that supplies the consuming callback', () => {
    const { bytes, source, anchor } = ReceiptHandoffFixture.fixture({
      'schema.ts': cursorSchema,
      'reader.ts': phasedReader,
    });
    const startedAt = '2026-12-05T00:00:00.000Z';
    const structure = new TypeScriptSirAnalysis()
      .extract({
        origin,
        startedAt,
        files: [...bytes].map(([path, value]) => ({ path, bytes: value })),
      })
      .candidate();
    const write = anchor('reader.ts', 'tx.insert(state)', '.onConflictDoUpdate(');
    const claim = anchor('reader.ts', 'const cursor =', '.get()?.value');
    const dispatch = anchor('writer.ts', 'return new Composer');
    const effect = anchor(
      'reader.ts',
      'tx.insert(applied).values({ job: key, payload: cursor.payload })',
    );
    const callable = (qualifiedSymbol: string, start: string, end: string) => ({
      kind: 'source',
      anchor: { ...anchor('reader.ts', start, end), kind: 'callable', qualifiedSymbol },
    });
    const producer = callable('Composer.write', 'private write', 'private apply');
    const consumer = callable('Composer.advance', 'async advance', 'private project');
    const target = callable('Composer.project', 'private project', 'private write');
    const evidence = [write, claim, dispatch, effect];
    const identity = {
      runId: 'offline/cursor',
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
            id: 'terminal',
            kind: 'qualified-relationship',
            basis: 'inferred',
            evidence,
            relationship: {
              kind: 'static-work-handoff',
              producer,
              consumer,
              write,
              claim,
              dispatch,
              mediator: anchor('schema.ts', 'const positions', 'const receipts'),
              work: anchor('reader.ts', 'payload: cursor.payload };'),
              eligibility: [anchor('reader.ts', "case 'done':")],
              correlation: [{ producer: write, consumer: claim }],
            },
          },
          {
            id: 'workflow',
            kind: 'workflow',
            basis: 'inferred',
            evidence,
            name: 'Resume completed work',
            objective: 'Persist a terminal cursor and use its payload on a later pass.',
            entries: ['save'],
            steps: [
              {
                id: 'save',
                name: 'Persist the terminal phase',
                participant: producer,
                occurrence: write,
              },
              {
                id: 'apply',
                name: 'Apply the saved payload',
                participant: target,
                occurrence: effect,
              },
            ],
            transitions: [
              {
                from: 'save',
                to: 'apply',
                basis: 'inferred',
                evidence,
                progression: { kind: 'handoff', witness: { kind: 'finding', id: 'terminal' } },
              },
            ],
          },
        ],
      }),
    );
    const policy = new TypeScriptSqlHandoffs(origin, source);
    const bind = (workflowEvidence: Pick<TypeScriptSqlHandoffs, 'handoff'>) =>
      new SemanticBindingService({
        origin,
        source,
        structure,
        workflowEvidence,
        producer: {
          id: 'terminal-fixture',
          producer: 'fixture',
          producerVersion: '1',
          startedAt,
          inputSha256: CanonicalIdentity.sha256(raw),
        },
      }).bind(SemanticFindingsContract.decode(raw, identity));

    const admitted = bind(policy);
    const snapshot = new SirSnapshotSchema().payload(admitted.draft.candidate());
    expect(admitted.dispositions.map(({ status }) => status)).toEqual(['bound', 'bound']);
    const transition = snapshot.records.find(({ kind }) => kind === RecordKinds.WorkflowTransition);
    if (transition?.kind !== RecordKinds.WorkflowTransition)
      throw new Error('Missing workflow transition');
    const witness = snapshot.records.find(({ id }) => id === transition.witnessId);
    expect(transition).toMatchObject({ progressionKind: 'handoff', basis: 'inferred' });
    expect(witness).toMatchObject({
      kind: 'background_work_and_events.StaticWorkHandoff',
      extensions: {
        'background_work_and_events.handoffCorrelationKey': [
          'customer_key',
          'job',
          "stage='done'",
          'target_digest',
        ],
      },
    });

    const mismatched = bind({
      handoff: (input) => {
        const proof = policy.handoff(input);
        if (proof?.callbackDispatch === undefined) return proof;
        return {
          ...proof,
          callbackDispatch: { ...proof.callbackDispatch, ingress: proof.dispatch },
        };
      },
    });
    expect(mismatched.dispositions[0]).toMatchObject({
      status: 'withheld',
      reason: 'work-handoff-callback-dispatch-not-established',
    });
    expect(
      mismatched.draft
        .candidate()
        .records.some(({ kind }) => kind === RecordKinds.WorkflowTransition),
    ).toBe(false);
  }, 15_000);

  it.each([
    ['the read uses another job', 'eq(state.job, key)', 'eq(state.job, other)'],
    ['the old lease is kept', 'token: null, ends: null', 'token: lease.fence, ends: null'],
    [
      'a different lease is released',
      'eq(leases.job, lease.value.subject.key)',
      'eq(leases.job, replacement)',
    ],
    ['the returned phase has no handler', "case 'done':", "case 'other':"],
    ['the default begins in the terminal phase', "?? { stage: 'read'", "?? { stage: 'done'"],
    [
      'the callback receives a replacement cursor',
      'this.project(tx, lease, cursor)',
      'this.project(tx, lease, other)',
    ],
    [
      'the handler reads a report',
      'tx.insert(applied).values({ job: key, payload: cursor.payload }).run()',
      'console.log(cursor.payload)',
    ],
    [
      'the durable effect uses other state',
      'payload: cursor.payload }).run()',
      'payload: unrelated }).run()',
    ],
    [
      'the transaction replaces the persisted state after releasing the lease',
      '.where(eq(leases.job, lease.value.subject.key)).run();',
      '.where(eq(leases.job, lease.value.subject.key)).run();\n      tx.delete(state).run();',
    ],
    [
      'the selector is unreachable',
      'switch (cursor.stage)',
      'return null;\n    switch (cursor.stage)',
    ],
    [
      'the effect is unreachable',
      "case 'done':\n        if",
      "case 'done':\n        return null;\n        if",
    ],
    ['the effect guard is false', 'if (cursor.payload)', 'if (false)'],
    [
      'the producer can never return the terminal discriminator',
      "return { stage: 'done', payload: cursor.payload };",
      "return true ? { stage: 'validate' } : { stage: 'done', payload: cursor.payload };",
    ],
  ])('withholds the continuation when %s', (_case, before, after) => {
    expect(
      ReceiptHandoffFixture.continuation({ 'reader.ts': phasedReader.replace(before, after) }),
    ).toBeUndefined();
  });
});
