import type { ArtifactDigest } from '@narys/workspace/architecture/application/repository-analysis-contract';
import { CommitSha } from '@narys/workspace/architecture/domain/identity';
import { LocalExtractionArtifacts } from '@narys/workspace/architecture/infrastructure/analysis/local-extraction-artifacts';
import {
  type FindingEvidenceAnchor,
  type FindingSourceAnchor,
  SemanticFindingsContract,
  type SemanticFindingsIdentity,
} from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { SqliteSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/sqlite-sir-jobs';
import { SqliteSirStore } from '@narys/workspace/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { resolve } from 'node:path';
import { z } from 'zod';
import { ExtractionEvidence } from './extraction-evidence';

import { SqliteDatabase } from '@narys/workspace/architecture/infrastructure/adapters/sqlite/database-sqlite';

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

/** Reads the previous evaluator's sealed SQLite inputs without scheduling workspace work. */
export class RecordedSnapshotEvidence {
  async read(input: {
    readonly workspaceId: string;
    readonly databasePath: string;
    readonly revision: string;
    readonly artifactDirectory?: string;
  }) {
    const { workspaceId, databasePath, artifactDirectory } = input;
    const revision = CommitSha.decode(input.revision)?.value;
    if (revision === undefined) throw new Error('Expected a pinned revision.');
    const started = performance.now();
    const connection = SqliteDatabase.openReadOnly(resolve(databasePath));
    try {
      const { db } = connection;
      const snapshots = new SqliteSirStore(db, new SirSnapshotSchema());
      const jobs = new SqliteSirJobs(db, snapshots);
      const id = jobs.snapshot(workspaceId, revision);
      const snapshot = id === undefined ? undefined : snapshots.find(workspaceId, id);
      if (snapshot === undefined)
        return { error: 'No admitted recorded snapshot exists for this revision.' };
      const origin = snapshot.records.find(({ id }) => id === snapshot.sourceRevisionId);
      if (origin?.kind !== 'SourceRevision' || origin.revisionIdentifier !== revision)
        return { error: 'The stored snapshot does not match the pinned evaluation revision.' };
      const row = db.$client
        .prepare<[string, string, string], { outcome: string | null; submission: string | null }>(
          `
        SELECT outcome_json AS outcome, submission_digest AS submission FROM sir_worker_job
        WHERE workspace_id = ? AND revision_identifier = ? AND snapshot_id = ? AND state = 'complete'
      `,
        )
        .get(workspaceId, revision, snapshot.snapshotId);
      const outcome = jobOutcomeSchema.safeParse(JSON.parse(row?.outcome ?? 'null'));
      const findings = outcome.success ? outcome.data.evidence?.findings : undefined;
      let proposals;
      if (artifactDirectory !== undefined) {
        if (findings === undefined)
          return { error: 'The completed job has no retained semantic findings to grade.' };
        try {
          // The completed job schema validates the content-addressed SHA-256 digest.
          proposals = await this.proposals(artifactDirectory, findings.digest as ArtifactDigest, {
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
        db.$client
          .prepare(
            `
        SELECT h.active_snapshot_pk FROM sir_workspace_head h JOIN sir_snapshot s
          ON s.snapshot_pk = h.active_snapshot_pk AND s.workspace_id = h.workspace_id
        WHERE h.workspace_id = ? AND s.snapshot_id = ?
      `,
          )
          .get(workspaceId, id) !== undefined;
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
          mode: 'recorded' as const,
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
