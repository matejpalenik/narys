import { CommitSha } from '../../src/feature/architecture/domain/identity';
import { runWorkspaceWorkerOnce } from '../../src/feature/architecture/infrastructure/runtime/analysis-worker-runtime';
import { WorkerEnvironmentParser } from '../../src/config/worker-environment';
import { SqliteSirJobs } from '../../src/feature/semantic-model/infrastructure/persistence/sqlite-sir-jobs';
import { SqliteSirStore } from '../../src/feature/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { SirSnapshotSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { setTimeout } from 'node:timers/promises';
import { resolve } from 'node:path';
import { z } from 'zod';

const datasets = {
  'bank-account': 'BANK_ACCOUNT',
  nextjs: 'NEXTJS',
  narys: 'NARYS',
} as const;
const contextSchema = z.object({
  vars: z.object({ dataset: z.enum(['bank-account', 'nextjs', 'narys']) }),
});

interface LiveEvaluationTarget {
  readonly desired: string;
  readonly initial: string;
  readonly state: string | null;
}

/** Evaluates one sealed revision with Promptfoo. Live mode drives the regular workspace worker. */
export default class NarysExtractionProvider {
  private readonly mode: 'recorded' | 'live';

  constructor(options: { readonly config?: { readonly mode?: 'recorded' | 'live' } } = {}) {
    this.mode = options.config?.mode ?? 'recorded';
  }

  id(): string {
    return 'narys-extraction-' + this.mode;
  }

  async callApi(
    _prompt: string,
    context: unknown,
    options?: { readonly abortSignal?: AbortSignal },
  ) {
    const {
      vars: { dataset },
    } = contextSchema.parse(context);
    const prefix = 'NARYS_EVAL_' + datasets[dataset];
    const workspaceId = process.env[`${prefix}_WORKSPACE`];
    const databasePath = process.env[`${prefix}_DATABASE`];
    const revision = CommitSha.decode(process.env[`${prefix}_REVISION`])?.value;
    if (workspaceId === undefined || databasePath === undefined || revision === undefined)
      return { error: `Missing workspace, database or pinned revision for ${dataset}.` };
    const signal = options?.abortSignal;
    if (this.mode === 'live' && signal === undefined)
      return { error: 'Live evaluation requires a cancellable Promptfoo run.' };
    const started = performance.now();
    const connection = new Database(resolve(databasePath), { readonly: true, fileMustExist: true });
    try {
      const db = drizzle(connection);
      const snapshots = new SqliteSirStore(db, new SirSnapshotSchema());
      const jobs = new SqliteSirJobs(db, snapshots);
      const env = this.mode === 'live' ? WorkerEnvironmentParser.parse(process.env) : undefined;
      if (
        env !== undefined &&
        (resolve(env.DATABASE_PATH) !== resolve(databasePath) ||
          env.NARYS_WORKSPACE_ID !== workspaceId)
      )
        return {
          error: 'The live worker configuration does not identify this evaluation workspace.',
        };
      for (;;) {
        const id = jobs.snapshot(workspaceId, revision);
        const snapshot = id === undefined ? undefined : snapshots.find(workspaceId, id);
        if (snapshot !== undefined) {
          const origin = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
          if (origin?.kind !== 'SourceRevision' || origin.revisionIdentifier !== revision)
            return { error: 'The stored snapshot does not match the pinned evaluation revision.' };
          const records = new Map<string, number>();
          const transfers = new Map<string, number>();
          const facets = new Map<string, number>();
          const count = (counter: Map<string, number>, kind: string) =>
            counter.set(kind, (counter.get(kind) ?? 0) + 1);
          for (const record of snapshot.records) {
            count(records, record.kind);
            if (record.kind === 'ControlFlowTransition') count(transfers, record.transitionKind);
            if ('facets' in record)
              for (const facet of record.facets ?? []) count(facets, facet.kind);
          }
          return {
            output: {
              dataset,
              revision,
              snapshotId: snapshot.snapshotId,
              ontology: snapshot.ontology,
              records: Object.fromEntries(records),
              transfers: Object.fromEntries(transfers),
              facets: Object.fromEntries(facets),
              coverage: {
                partial: snapshot.coverage.filter(({ status }) => status === 'partial').length,
                complete: snapshot.coverage.filter(({ status }) => status === 'complete').length,
              },
            },
            metadata: { evaluationDurationMs: Math.round(performance.now() - started) },
          };
        }
        if (env === undefined)
          return { error: 'No admitted recorded snapshot exists for this revision.' };
        const target: LiveEvaluationTarget | undefined = db.get<LiveEvaluationTarget>(sql`
          SELECT coalesce(h.desired_revision_identifier, w.initial_revision) AS desired,
            w.initial_revision AS initial, j.state FROM architecture_workspace w
          LEFT JOIN sir_workspace_head h ON h.workspace_id = w.id
          LEFT JOIN sir_worker_job j ON j.workspace_id = w.id AND j.revision_identifier = ${revision}
          WHERE w.id = ${workspaceId}`);
        if (target === undefined || target.initial !== revision || target.desired !== revision)
          return {
            error:
              'Live evaluation requires a dedicated workspace set up at this evaluation commit.',
          };
        if (target.state === 'failed') return { error: 'The canonical extraction job failed.' };
        signal?.throwIfAborted();
        await runWorkspaceWorkerOnce({
          environment: env,
          ...(signal === undefined ? {} : { signal }),
        });
        await setTimeout(5_000, undefined, { signal });
      }
    } finally {
      connection.close();
    }
  }
}
