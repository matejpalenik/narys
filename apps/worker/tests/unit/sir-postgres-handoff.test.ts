import type { WorkHandoffProof } from '../../src/feature/semantic-model/domain/workflow-evidence-policy';
import type {
  PinnedSourceReader,
  EvidenceSpan,
} from '@narys/semantic-model/domain/source-evidence';
import type { FindingSourceAnchor } from '../../src/feature/semantic-model/contract/semantic-findings-contract';
import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { EvidenceRevisions, PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { SemanticBindingService } from '../../src/feature/semantic-model/application/semantic-binding';
import { SemanticFindingsContract } from '../../src/feature/semantic-model/contract/semantic-findings-contract';
import { TypeScriptSqlHandoffs } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sql-handoffs';
import { TypeScriptSirAnalysis } from '../../src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';

const origin = { repository: 'fixture:postgres-job', revision: 'fixed' };
const schema = `CREATE TABLE work_queue (
  workspace_id TEXT NOT NULL, revision_identifier TEXT NOT NULL,
  created_at BIGINT NOT NULL, next_attempt_at BIGINT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued', lease_token TEXT, lease_expires_at BIGINT,
  PRIMARY KEY (workspace_id, revision_identifier)
);`;
const writer = `import { sql } from 'drizzle-orm';
import { PostgresDatabase, type NarysDatabase } from './database';
interface Target { readonly workspace: string; readonly revision: string; }
export class Submitter {
  constructor(private readonly db: NarysDatabase) {}
  async schedule(target: Target, now: number) {
    return PostgresDatabase.transaction(this.db, async (transaction) => {
      await transaction.execute(sql\`INSERT INTO work_queue
        (workspace_id, revision_identifier, created_at, next_attempt_at)
        VALUES (\${target.workspace}, \${target.revision}, \${now}, \${now})\`);
    });
  }
}`;
const database = `import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
export type NarysDatabase = NodePgDatabase<typeof schema>;
export class PostgresDatabase {
  readonly db: NarysDatabase;
  private constructor(private readonly pool: pg.Pool) { this.db = drizzle(pool, { schema }); }
  static open(connectionString: string): PostgresDatabase {
    return new PostgresDatabase(new pg.Pool({ connectionString }));
  }
  static async transaction(database, operation, config) {
    const client = await database.$client.connect();
    try { return await drizzle(client, { schema }).transaction(operation, config); }
    finally { client.release(); }
  }
}`;
const adapter = `export class PostgresQuery {
  static async rows(executor, query) { return (await executor.execute(query)).rows; }
  static async first(executor, query) { return (await this.rows(executor, query))[0]; }
}`;
const store = `import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { PostgresQuery } from './query';
import type { NarysDatabase } from './database';
const duration = 2 * 60 * 1000;
export class Jobs {
  constructor(private readonly db: NarysDatabase) {}
  claim(workspaceId: string, now: number, otherWorkspace: string) {
    const token = randomUUID();
    return PostgresQuery.first(this.db, sql\`
      WITH candidate AS (
        SELECT j.revision_identifier FROM work_queue j
        LEFT JOIN workspace_head h ON h.workspace_id = j.workspace_id
        WHERE j.workspace_id = \${workspaceId} AND j.state = 'queued' AND j.next_attempt_at <= \${now}
          AND (j.lease_expires_at IS NULL OR j.lease_expires_at <= \${now})
        ORDER BY j.revision_identifier <> h.desired_revision_identifier, j.next_attempt_at,
          j.revision_identifier COLLATE "C"
        LIMIT 1 FOR UPDATE OF j SKIP LOCKED
      )
      UPDATE work_queue j SET lease_token = \${token}, lease_expires_at = \${now + duration}
      FROM candidate WHERE j.workspace_id = \${workspaceId} AND j.revision_identifier = candidate.revision_identifier
      RETURNING j.workspace_id AS "workspaceId", j.revision_identifier AS revision,
        j.lease_token AS token, j.created_at::float8 AS "createdAt"\`);
  }
}`;
const worker = `import { Jobs } from './store';
import { PostgresDatabase, type NarysDatabase } from './database';
function run(job) { return job.revision; }
export async function process(connectionString: string, workspace: string, now: number, otherWorkspace: string) {
  const database = PostgresDatabase.open(connectionString);
  const db = database.db;
  const jobs = new Jobs(db);
  const job = await jobs.claim(workspace, now, otherWorkspace);
  if (job === undefined) return;
  return run(job);
}`;

class PostgresHandoffFixture {
  private constructor() {}

  public static fixture(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
  ): {
    readonly source: ReadonlyMap<string, Buffer>;
    readonly reader: PinnedSourceReader;
    readonly file: (path: string) => EvidenceSpan;
    readonly range: (path: string) => Extract<FindingSourceAnchor['range'], { kind: 'lines' }>;
  } {
    const source = new Map(
      Object.entries({
        'schema.sql': schema,
        'writer.ts': writer,
        'query.ts': adapter,
        'database.ts': database,
        'store.ts': store,
        'worker.ts': worker,
        ...overrides,
      }).map(([path, text]) => [path, Buffer.from(text)]),
    );
    const reader = { read: (_origin: typeof origin, path: string) => source.get(path) };
    const pinned = new PinnedEvidence(EvidenceRevisions.create(origin, []), reader);
    const range = (path: string) => ({
      kind: 'lines' as const,
      startLine: 1,
      endLine: (source.get(path)?.toString() ?? '').split('\n').length,
    });
    const file = (path: string) => pinned.locate(origin, path, range(path));
    return { source, reader, file, range };
  }

  public static proof(
    this: void,
    overrides: Readonly<Record<string, string>> = {},
  ): WorkHandoffProof | undefined {
    const { reader, file } = PostgresHandoffFixture.fixture(overrides);
    return new TypeScriptSqlHandoffs(origin, reader).handoff({
      mediator: file('schema.sql'),
      write: file('writer.ts'),
      claim: file('store.ts'),
      dispatch: file('worker.ts'),
      consumer: file('worker.ts'),
    });
  }
}

describe('PostgreSQL locked work claim', () => {
  it('links the written workspace and revision to the guarded worker dispatch', () => {
    expect(PostgresHandoffFixture.proof()).toMatchObject({
      resource: 'work_queue',
      keys: ['revision_identifier', 'workspace_id'],
      discriminator: ["state='queued'"],
      write: { path: 'writer.ts' },
      claim: { path: 'store.ts' },
      dispatch: { path: 'worker.ts' },
      eligibility: { path: 'worker.ts' },
    });
  });

  it.each([
    ['missing row lock', { 'store.ts': store.replace('FOR UPDATE OF j SKIP LOCKED', '') }],
    [
      'different workspace on the update',
      {
        'store.ts': store.replace(
          'WHERE j.workspace_id = ${workspaceId} AND j.revision',
          'WHERE j.workspace_id = ${otherWorkspace} AND j.revision',
        ),
      },
    ],
    ['nonpositive lease', { 'store.ts': store.replace('2 * 60 * 1000', '0') }],
    [
      'a queue constraint that rejects the offered state',
      {
        'schema.sql': schema.replace(
          "DEFAULT 'queued'",
          "DEFAULT 'queued' CHECK (state = 'suspended')",
        ),
      },
    ],
    [
      'an inequality on equivalent PostgreSQL numeric literals',
      {
        'schema.sql': schema.replace(
          'PRIMARY KEY',
          'priority BIGINT DEFAULT 1 CHECK (priority <> 1.0), PRIMARY KEY',
        ),
      },
    ],
    [
      'a nested equality on equivalent PostgreSQL numeric literals',
      {
        'schema.sql': schema.replace(
          'PRIMARY KEY',
          'priority BIGINT DEFAULT 1 CHECK ((priority = 1.0) = FALSE), PRIMARY KEY',
        ),
      },
    ],
    [
      'an unmodeled check expression in a Boolean disjunction',
      {
        'schema.sql': schema.replace(
          'PRIMARY KEY',
          'priority BIGINT DEFAULT 1 CHECK (priority = (1 / 0) OR TRUE), PRIMARY KEY',
        ),
      },
    ],
    [
      'an explicitly substituted worker database proxy',
      {
        'worker.ts': worker.replace(
          'const db = database.db;',
          'const db = { execute: async () => ({ rows: [] }) } as unknown as NarysDatabase;',
        ),
      },
    ],
    [
      'a database constructor that replaces the Drizzle client',
      {
        'database.ts': database.replace(
          'this.db = drizzle(pool, { schema });',
          'this.db = drizzle(pool, { schema }); this.db = { execute: async () => ({ rows: [] }) } as unknown as NarysDatabase;',
        ),
      },
    ],
    [
      'a rolled-back write',
      { 'writer.ts': writer.replace('    });', "      throw new Error('rollback');\n    });") },
    ],
    [
      'a fake SQL executor',
      {
        'store.ts': store.replace(
          'first(this.db,',
          'first({ execute: async () => ({ rows: [] }) },',
        ),
      },
    ],
    [
      'an undefined claim reaching dispatch',
      { 'worker.ts': worker.replace('job === undefined', 'job === null') },
    ],
    [
      'dispatch of only part of the composite key',
      { 'worker.ts': worker.replace('run(job);', 'run(job.workspaceId);') },
    ],
    [
      'a transformed queue default',
      { 'schema.sql': schema.replace("DEFAULT 'queued'", "DEFAULT 'queued'::char(1)") },
    ],
    [
      'an omitted required lease column',
      { 'schema.sql': schema.replace('lease_token TEXT', 'lease_token TEXT NOT NULL') },
    ],
    [
      'case-sensitive table mismatch',
      { 'writer.ts': writer.replace('INTO work_queue', 'INTO "Work_Queue"') },
    ],
    [
      'a transaction receiver other than the callback parameter',
      { 'writer.ts': writer.replace('transaction.execute', 'transaction.other.execute') },
    ],
    [
      'untyped SQL fragments in an insert',
      { 'writer.ts': writer.replace('workspace: string', 'workspace: SQL') },
    ],
    [
      'an unrelated transaction callback',
      {
        'database.ts': database.replace(
          'transaction(operation, config)',
          'transaction(unrelated, config)',
        ),
      },
    ],
    [
      'different SQL adapter behavior',
      { 'query.ts': adapter.replace('executor.execute(query)', 'executor.find(query)') },
    ],
    [
      'dispatch with no guard',
      { 'worker.ts': worker.replace('  if (job === undefined) return;\n', '') },
    ],
  ])('withholds a proof for %s', (_reason, overrides) => {
    expect(PostgresHandoffFixture.proof(overrides)).toBeUndefined();
  });

  it.each([
    'jsonb_typeof(payload) OR TRUE',
    'jsonb_typeof(payload) = TRUE OR TRUE',
    "(jsonb_typeof(payload) = 'object') = 'queued' OR TRUE",
  ])('withholds a proof for the CHECK type mismatch in %s', (check) => {
    expect(
      PostgresHandoffFixture.proof({
        'schema.sql': schema.replace('PRIMARY KEY', `payload JSONB CHECK (${check}), PRIMARY KEY`),
      }),
    ).toBeUndefined();
  });

  it('accepts a nullable JSONB payload with a checked object constraint', () => {
    expect(
      PostgresHandoffFixture.proof({
        'schema.sql': schema.replace(
          'PRIMARY KEY',
          "payload JSONB CHECK (payload IS NULL OR jsonb_typeof(payload) = 'object'), PRIMARY KEY",
        ),
      }),
    ).toBeDefined();
  });

  it('binds the handoff only when the compiler confirms the checked adapters', () => {
    const { source, reader, range } = PostgresHandoffFixture.fixture();
    const startedAt = '2026-12-05T00:00:00Z';
    const structure = new TypeScriptSirAnalysis()
      .extract({ origin, startedAt, files: [...source].map(([path, bytes]) => ({ path, bytes })) })
      .candidate();
    const anchor = (path: string) => ({ path, range: range(path) });
    const callable = (path: string, qualifiedSymbol: string) => ({
      kind: 'source',
      anchor: { ...anchor(path), kind: 'callable', qualifiedSymbol },
    });
    const identity = {
      runId: 'offline/locked-work-claim',
      federationSha256: structure.ontology.federationSha256,
    };
    const evidence = [anchor('writer.ts'), anchor('store.ts'), anchor('worker.ts')];
    const raw = Buffer.from(
      JSON.stringify({
        ...identity,
        version: 'narys-semantic-findings/v1',
        ontologySelection: [
          { module: 'background_work_and_events', applicability: 'applicable', evidence },
        ],
        findings: [
          {
            id: 'postgres-handoff',
            kind: 'qualified-relationship',
            basis: 'inferred',
            evidence,
            relationship: {
              kind: 'static-work-handoff',
              producer: callable('writer.ts', 'Submitter.schedule'),
              consumer: callable('worker.ts', 'process'),
              mediator: anchor('schema.sql'),
              work: anchor('worker.ts'),
              write: anchor('writer.ts'),
              claim: anchor('store.ts'),
              dispatch: anchor('worker.ts'),
              correlation: [{ producer: anchor('writer.ts'), consumer: anchor('store.ts') }],
            },
          },
        ],
      }),
    );
    const policy = new TypeScriptSqlHandoffs(origin, reader);
    const bind = (workflowEvidence: Pick<TypeScriptSqlHandoffs, 'handoff'>) =>
      new SemanticBindingService({
        origin,
        structure,
        source: reader,
        workflowEvidence,
        producer: {
          id: 'fixture',
          producer: 'codex',
          producerVersion: 'fixture',
          startedAt,
          inputSha256: CanonicalIdentity.sha256(raw),
        },
      }).bind(SemanticFindingsContract.decode(raw, identity));

    const bound = bind(policy);
    expect(bound.dispositions[0]?.status).toBe('bound');
    const snapshot = new SirSnapshotSchema().payload(bound.draft.candidate());
    expect(
      snapshot.records.filter(
        ({ kind }) => kind === RecordKinds.BackgroundWorkAndEvents.StaticWorkHandoff,
      ),
    ).toHaveLength(1);

    const mismatched = bind({
      handoff: (input) => {
        const verified = policy.handoff(input);
        const [writerAdapter, claimAdapter] = verified?.adapterBindings ?? [];
        if (verified === undefined || writerAdapter === undefined || claimAdapter === undefined)
          throw new Error('Expected both checked adapter bindings');
        return {
          ...verified,
          adapterBindings: [{ ...writerAdapter, callable: claimAdapter.callable }],
        };
      },
    });
    expect(mismatched.dispositions[0]).toMatchObject({
      status: 'withheld',
      reason: 'work-handoff-adapter-not-established',
    });
  });
});
