import { resolve } from 'node:path';
import {
  ArtifactIdentity,
  type ArtifactDigest,
} from '@narys/shared/architecture/application/repository-analysis-contract';
import { CommitSha } from '@narys/shared/architecture/domain/identity';
import { LocalExtractionArtifacts } from '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts';
import {
  type FindingEvidenceAnchor,
  type FindingSourceAnchor,
  SemanticFindingsContract,
  type SemanticFindingsIdentity,
} from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { PostgresSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { z } from 'zod';
import type { ReadableSirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { ExtractionEvidence, type SnapshotExtractionEvidence } from './extraction-evidence';

import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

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

interface SourceRange {
  readonly path: string;
  readonly from: number;
  readonly to: number;
}

interface ProposedOccurrence extends SourceRange {
  readonly kind: FindingSourceAnchor['kind'];
  readonly qualifiedSymbol: string | undefined;
  readonly columns?: { readonly from: number; readonly to: number };
}

interface ProposedEvidence {
  readonly behaviorGroups: readonly {
    readonly region: SourceRange;
    readonly members: readonly ProposedOccurrence[];
    readonly evidence: readonly SourceRange[];
  }[];
  readonly interpretations: readonly {
    readonly subject: ProposedOccurrence | null;
    readonly evidence: readonly SourceRange[];
  }[];
}

interface CoverageCounts {
  readonly complete: number;
  readonly partial: number;
  readonly 'not-assessed': number;
}

interface RecordedSnapshotOutput {
  readonly revision: string;
  readonly snapshotId: ReadableSirSnapshot['snapshotId'];
  readonly schemaVersion: ReadableSirSnapshot['schemaVersion'];
  readonly mode: 'recorded';
  readonly admission: 'sealed';
  readonly published: boolean;
  readonly ontology: ReadableSirSnapshot['ontology'];
  readonly evidence: SnapshotExtractionEvidence;
  readonly proposals?: ProposedEvidence;
  readonly runtimeWorkItems: number;
  readonly outcome?: z.output<typeof jobOutcomeSchema>;
  readonly coverage: {
    readonly partial: number;
    readonly complete: number;
    readonly byAnalysis: Readonly<Record<string, CoverageCounts>>;
  };
}

type RecordedSnapshotResult =
  | { readonly error: string }
  | {
      readonly output: RecordedSnapshotOutput;
      readonly metadata: { readonly evaluationDurationMs: number };
    };

/** Reads the previous evaluator's sealed PostgreSQL inputs without scheduling workspace work. */
export class RecordedSnapshotEvidence {
  public async read(input: {
    readonly workspaceId: string;
    readonly databaseUrl: string;
    readonly revision: string;
    readonly artifactDirectory?: string;
  }): Promise<RecordedSnapshotResult> {
    const { workspaceId, databaseUrl, artifactDirectory } = input;
    const revision = CommitSha.decode(input.revision)?.value;
    if (revision === undefined) throw new Error('Expected a pinned revision.');
    const started = performance.now();
    const connection = PostgresDatabase.open(databaseUrl);
    try {
      await connection.verify();
      const { db } = connection;
      const snapshots = new PostgresSirStore(db, new SirSnapshotSchema());
      const jobs = new PostgresSirJobs(db, snapshots);
      const id = await jobs.snapshot(workspaceId, revision);
      const snapshot = id === undefined ? undefined : await snapshots.find(workspaceId, id);
      if (snapshot === undefined)
        return { error: 'No admitted recorded snapshot exists for this revision.' };
      const origin = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
      if (origin?.kind !== RecordKinds.SourceRevision || origin.revisionIdentifier !== revision)
        return { error: 'The stored snapshot does not match the pinned evaluation revision.' };
      const {
        rows: [row],
      } = await db.$client.query<{ outcome: unknown; submission: string | null }>(
        `SELECT outcome_json AS outcome, submission_digest AS submission FROM sir_worker_job
        WHERE workspace_id = $1 AND revision_identifier = $2 AND snapshot_id = $3 AND state = 'complete'`,
        [workspaceId, revision, snapshot.snapshotId],
      );
      const outcome = jobOutcomeSchema.safeParse(row?.outcome);
      const findings = outcome.success ? outcome.data.evidence?.findings : undefined;
      let proposals: ProposedEvidence | undefined;
      if (artifactDirectory !== undefined) {
        const digest = findings?.digest;
        if (digest === undefined || !ArtifactIdentity.isDigest(digest))
          return { error: 'The completed job has no retained semantic findings to grade.' };
        try {
          proposals = await this.#proposals(artifactDirectory, digest, {
            runId: `${workspaceId}/${revision}`,
            federationSha256: snapshot.ontology.federationSha256,
          });
        } catch {
          return {
            error: 'Retained semantic findings could not be verified against this job.',
          };
        }
      }
      const hostedSubmission = findings === undefined ? undefined : (row?.submission ?? undefined);
      const published =
        (
          await db.$client.query(
            `SELECT h.active_snapshot_pk FROM sir_workspace_head h JOIN sir_snapshot s
          ON s.snapshot_pk = h.active_snapshot_pk AND s.workspace_id = h.workspace_id
        WHERE h.workspace_id = $1 AND s.snapshot_id = $2`,
            [workspaceId, id],
          )
        ).rowCount === 1;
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
          revision,
          snapshotId: snapshot.snapshotId,
          schemaVersion: snapshot.schemaVersion,
          mode: 'recorded',
          admission: 'sealed',
          published,
          ontology: snapshot.ontology,
          evidence: new ExtractionEvidence(snapshot, hostedSubmission).describe(),
          ...(proposals === undefined ? {} : { proposals }),
          runtimeWorkItems: snapshot.records.filter(
            ({ kind }) =>
              kind === RecordKinds.BackgroundWorkAndEvents.WorkItem ||
              kind === RecordKinds.BackgroundWorkAndEvents.WorkerBinding,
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
    } finally {
      await connection.close();
    }
  }

  async #proposals(
    directory: string,
    digest: ArtifactDigest,
    identity: SemanticFindingsIdentity,
  ): Promise<ProposedEvidence> {
    const bytes = await new LocalExtractionArtifacts(resolve(directory)).read(digest);
    const { findings } = SemanticFindingsContract.decode(bytes, identity);
    return {
      behaviorGroups: findings.flatMap((finding) =>
        finding.kind === 'behavior-group'
          ? [
              {
                region: this.#span(finding.region),
                members: finding.members.map((anchor) => this.#occurrence(anchor)),
                evidence: finding.evidence.map((anchor) => this.#span(anchor)),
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
                    ? this.#occurrence(finding.subject.anchor)
                    : null,
                evidence: finding.evidence.map((anchor) => this.#span(anchor)),
              },
            ]
          : [],
      ),
    };
  }

  #span({ path, range }: FindingEvidenceAnchor): SourceRange {
    return { path, from: range.startLine, to: range.endLine };
  }

  #occurrence(anchor: FindingSourceAnchor): ProposedOccurrence {
    const { kind, qualifiedSymbol, range } = anchor;
    return {
      ...this.#span(anchor),
      kind,
      qualifiedSymbol,
      ...(range.kind === 'columns'
        ? { columns: { from: range.startColumn, to: range.endColumn } }
        : {}),
    };
  }
}
