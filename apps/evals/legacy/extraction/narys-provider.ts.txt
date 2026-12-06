import type { ArtifactDigest } from '@narys/workspace/architecture/application/repository-analysis-contract';
import { CommitSha } from '@narys/workspace/architecture/domain/identity';
import { LocalExtractionArtifacts } from '@narys/workspace/architecture/infrastructure/analysis/local-extraction-artifacts';
import { runWorkspaceWorkerOnce } from '../../../worker/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime';
import { WorkerEnvironmentParser } from '../../../worker/src/config/worker-environment';
import {
  type FindingEvidenceAnchor,
  type FindingSourceAnchor,
  SemanticFindingsContract,
  type SemanticFindingsIdentity,
} from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { SqliteSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/sqlite-sir-jobs';
import { SqliteSirStore } from '@narys/workspace/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { setTimeout } from 'node:timers/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { ExtractionEvidence } from './extraction-evidence';

const datasets = {
  'bank-account': 'BANK_ACCOUNT',
  nextjs: 'NEXTJS',
  narys: 'NARYS',
  tinybench: 'TINYBENCH',
} as const;
const contextSchema = z.object({
  vars: z.object({ dataset: z.enum(['bank-account', 'nextjs', 'narys', 'tinybench']) }),
});

const jobOutcomeSchema = z.object({
  extraction: z.object({ phase: z.string() }).optional(),
  evidence: z
    .object({
      sourceScope: z
        .object({
          digest: z.string().regex(/^[a-f0-9]{64}$/),
          includedFiles: z.number().int().nonnegative(),
          excludedEntries: z.number().int().nonnegative(),
        })
        .optional(),
      findings: z
        .object({
          digest: z.string().regex(/^[a-f0-9]{64}$/),
          bindingDigest: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .optional(),
          count: z.number().int().nonnegative(),
          bound: z.number().int().nonnegative(),
          withheld: z.number().int().nonnegative(),
          usage: z
            .object({
              inputTokens: z.number(),
              outputTokens: z.number(),
              totalTokens: z.number(),
            })
            .nullable(),
          consumedCents: z.number().nullable(),
        })
        .optional(),
      structuralMilliseconds: z.number().optional(),
    })
    .optional(),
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
    const artifactDirectory = process.env[`${prefix}_ARTIFACTS`];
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
          const row = db.get<{ outcome: string | null; submission: string | null }>(sql`
            SELECT outcome_json AS outcome, submission_digest AS submission FROM sir_worker_job
            WHERE workspace_id = ${workspaceId} AND revision_identifier = ${revision}
              AND snapshot_id = ${snapshot.snapshotId} AND state = 'complete'
          `);
          const outcome = jobOutcomeSchema.safeParse(JSON.parse(row?.outcome ?? 'null'));
          const findings = outcome.success ? outcome.data.evidence?.findings : undefined;
          let proposals;
          if (artifactDirectory !== undefined) {
            if (findings === undefined)
              return { error: 'The completed job has no retained semantic findings to grade.' };
            try {
              // The completed job schema validates the content-addressed SHA-256 digest.
              proposals = await this.proposals(
                artifactDirectory,
                findings.digest as ArtifactDigest,
                {
                  runId: `${workspaceId}/${revision}`,
                  federationSha256: snapshot.ontology.federationSha256,
                },
              );
            } catch {
              return {
                error: 'Retained semantic findings could not be verified against this job.',
              };
            }
          }
          const hostedSubmission =
            findings === undefined ? undefined : (row?.submission ?? undefined);
          const published =
            db.get(sql`
            SELECT h.active_snapshot_pk FROM sir_workspace_head h JOIN sir_snapshot s
              ON s.snapshot_pk = h.active_snapshot_pk AND s.workspace_id = h.workspace_id
            WHERE h.workspace_id = ${workspaceId} AND s.snapshot_id = ${id}
          `) !== undefined;
          const byAnalysis = new Map<
            string,
            { complete: number; partial: number; 'not-assessed': number }
          >();
          for (const { analysis, status } of snapshot.coverage) {
            const counts = byAnalysis.get(analysis) ?? {
              complete: 0,
              partial: 0,
              'not-assessed': 0,
            };
            counts[status] += 1;
            byAnalysis.set(analysis, counts);
          }
          return {
            output: {
              dataset,
              revision,
              snapshotId: snapshot.snapshotId,
              schemaVersion: snapshot.schemaVersion,
              mode: this.mode,
              admission: 'sealed',
              published,
              ontology: snapshot.ontology,
              evidence: new ExtractionEvidence(snapshot, hostedSubmission).describe(),
              ...(proposals === undefined ? {} : { proposals }),
              runtimeWorkItems: snapshot.records.filter(
                ({ kind }) =>
                  kind === 'background_work_and_events.WorkItem' ||
                  kind === 'background_work_and_events.WorkerBinding',
              ).length,
              ...(outcome.success ? { outcome: outcome.data } : {}),
              coverage: {
                partial: snapshot.coverage.filter(({ status }) => status === 'partial').length,
                complete: snapshot.coverage.filter(({ status }) => status === 'complete').length,
                byAnalysis: Object.fromEntries(byAnalysis),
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

  private async proposals(
    directory: string,
    digest: ArtifactDigest,
    identity: SemanticFindingsIdentity,
  ) {
    const bytes = await new LocalExtractionArtifacts(resolve(directory)).read(digest);
    const { findings } = SemanticFindingsContract.decode(bytes, identity);
    return {
      behaviorGroups: findings.flatMap((finding) =>
        finding.kind === 'behavior-group'
          ? [
              {
                region: this.span(finding.region),
                members: finding.members.map((anchor) => this.occurrence(anchor)),
                evidence: finding.evidence.map((anchor) => this.span(anchor)),
              },
            ]
          : [],
      ),
      interpretations: findings.flatMap((finding) =>
        finding.kind === 'interpretation'
          ? [
              {
                subject:
                  finding.subject.kind === 'source'
                    ? this.occurrence(finding.subject.anchor)
                    : null,
                evidence: finding.evidence.map((anchor) => this.span(anchor)),
              },
            ]
          : [],
      ),
    };
  }

  private span({ path, range }: FindingEvidenceAnchor) {
    return { path, from: range.startLine, to: range.endLine };
  }

  private occurrence(anchor: FindingSourceAnchor) {
    const { kind, qualifiedSymbol, range } = anchor;
    return {
      ...this.span(anchor),
      kind,
      qualifiedSymbol,
      ...(range.kind === 'columns'
        ? { columns: { from: range.startColumn, to: range.endColumn } }
        : {}),
    };
  }
}
