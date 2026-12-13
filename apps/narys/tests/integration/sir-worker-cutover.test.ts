import type { FindingSourceAnchor } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { PostgresTestDatabase } from '../support/postgres-test-database';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import { PostgresQuery } from '@narys/shared/architecture/infrastructure/adapters/postgres/postgres-query';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Snapshot } from '@narys/semantic-model';
import { RecordedSnapshotEvidence } from '../../../evals/legacy/extraction/recorded-snapshot-evidence';
import {
  ArtifactIdentity,
  type AnalysisRunReference,
  type ArtifactDigest,
} from '@narys/shared/architecture/application/repository-analysis-contract';

import { CanonicalAnalysisRunner } from '../../../worker/src/feature/architecture/application/canonical-analysis-runner';
import {
  PinnedSourceTemporarilyUnavailable,
  type PinnedSourceCodeRepositorySource,
} from '@narys/shared/architecture/application/pinned-repository-source';
import { PinnedRepositoryInvestigation } from '../../../worker/src/feature/architecture/infrastructure/analysis/pinned-repository-investigation';
import { PostgresIntegrationDiscoveryStore } from '@narys/shared/architecture/infrastructure/stores/integration-discovery-postgres';
import {
  CanonicalIdentity,
  type SourceOrigin,
} from '@narys/semantic-model/domain/canonical-identity';
import type { PinnedSourceReader } from '@narys/semantic-model/domain/source-evidence';
import {
  ManagedSemanticFailure,
  type ManagedSemanticDiscovery,
  type ManagedSemanticInputs,
  type ManagedSemanticReceipt,
} from '../../../worker/src/feature/semantic-model/application/managed-semantic-discovery';
import { SEMANTIC_FINDINGS_VERSION } from '../../../worker/src/feature/semantic-model/contract/semantic-findings-contract';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { TypeScriptSqlHandoffs } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sql-handoffs';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import { JenaSirOntology } from '../../../worker/src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology';
import { PinnedOntologyRelease } from '../../../worker/src/feature/semantic-model/infrastructure/ontology/pinned-ontology-release';
import { LocalExtractionArtifacts } from '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts';
import { PostgresSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { ProjectionWire } from '@narys/projection/wire';
import { AssociationKinds, RecordKinds } from '@narys/semantic-model/vocabulary';
import { SourceBindingPolicy } from '@narys/semantic-model/domain/source-binding-policy';

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const old = 'a'.repeat(40);
const next = 'b'.repeat(40);
const prHead = 'e'.repeat(40);
const jena = process.env.NARYS_JENA_BIN;
const path = 'example.ts';
const empty = 'f'.repeat(40);
const invalidFindings = Buffer.from('{ invalid findings');
const deadCall = 'new Account().balance()';
const unreachableBranch = `  switch (1 as number) { case 1: return 2; default: return ${deadCall}; }`;

class WorkerCutoverFixture {
  private constructor() {}

  public static anchor(this: void, kind: 'module' | 'callable', endLine = 1): FindingSourceAnchor {
    return {
      path,
      kind,
      range: { kind: 'lines', startLine: 1, endLine },
      ...(kind === 'callable' ? { qualifiedSymbol: 'Account.balance' } : {}),
    };
  }

  public static bytesFor(this: void, revision: string): Buffer {
    return Buffer.from(
      [
        `export class Account { balance() { return ${revision === old ? 1 : 2} } }`,
        '',
        'export function read(): number {',
        '  const account = new Account();',
        '  return account.balance(); }',
        '',
        'export function unrelated(): number {',
        unreachableBranch,
        '}',
        '',
        'const flag = false;',
      ].join('\n'),
    );
  }

  public static findingsFor(
    this: void,
    identity: ManagedSemanticInputs['identity'],
    includeUnsupported = false,
  ): Buffer {
    const moduleAnchor = WorkerCutoverFixture.anchor('module', includeUnsupported ? 11 : 1);
    const moduleCitation = { path, range: moduleAnchor.range };
    const read = {
      kind: 'callable',
      path,
      qualifiedSymbol: 'read',
      range: { kind: 'lines', startLine: 3, endLine: 5 },
    };
    const unrelated = {
      kind: 'callable',
      path,
      qualifiedSymbol: 'unrelated',
      range: { kind: 'lines', startLine: 7, endLine: 9 },
    };
    return Buffer.from(
      JSON.stringify({
        ...identity,
        version: SEMANTIC_FINDINGS_VERSION,
        ontologySelection: [
          { module: 'software', applicability: 'applicable', evidence: [moduleCitation] },
        ],
        findings: identity.runId.endsWith(empty)
          ? []
          : [
              {
                kind: 'responsibility',
                id: 'accounts',
                name: 'Accounts',
                purpose: 'Own account balances.',
                basis: 'inferred',
                evidence: [moduleCitation],
                members: [{ role: 'owner', anchor: moduleAnchor }],
              },
              {
                kind: 'capability',
                id: 'balance',
                name: 'Read balance',
                purpose: 'Report the account balance.',
                basis: 'source-supported',
                evidence: includeUnsupported
                  ? [citation, readCallCitation, flagCitation]
                  : [citation],
                exposedBy: { kind: 'finding', id: 'accounts' },
                entries: [includeUnsupported ? read : WorkerCutoverFixture.anchor('callable')],
                implementations: [
                  WorkerCutoverFixture.anchor('callable'),
                  ...(includeUnsupported ? [unrelated] : []),
                ],
              },
              ...(includeUnsupported
                ? [
                    {
                      kind: 'capability',
                      id: 'encrypt-credit-cards',
                      name: 'Encrypt credit card numbers',
                      purpose: 'The software encrypts credit card numbers.',
                      basis: 'source-supported',
                      exposedBy: { kind: 'source', anchor: read },
                      entries: [read],
                      implementations: [unrelated],
                      evidence: [flagCitation],
                    },
                    {
                      kind: 'capability',
                      id: 'unreachable-balance',
                      name: 'Report the balance from the fallback',
                      purpose: 'Read the balance in the fallback case.',
                      basis: 'source-supported',
                      exposedBy: { kind: 'source', anchor: unrelated },
                      entries: [unrelated],
                      implementations: [WorkerCutoverFixture.anchor('callable')],
                      evidence: [unreachableCitation],
                    },
                  ]
                : []),
              {
                kind: 'interpretation',
                id: 'unverified',
                description: 'Unverified effect.',
                subject: {
                  kind: 'source',
                  anchor: {
                    ...WorkerCutoverFixture.anchor('callable'),
                    range: { kind: 'lines', startLine: 99, endLine: 99 },
                  },
                },
                basis: 'inferred',
                evidence: [moduleCitation],
              },
            ],
      }),
    );
  }

  public static pinnedSource(
    this: void,
    content: (revision: string) => Buffer,
    read: (revision: string) => Promise<Buffer> = (revision) => Promise.resolve(content(revision)),
    otherFiles: (revision: string) => ReadonlyMap<string, Buffer> = () => new Map(),
  ): PinnedSourceCodeRepositorySource {
    return {
      inventory: ({ source }) => Promise.resolve(ArtifactIdentity.digest(source.commit)),
      readInventory: ({ source }) =>
        Promise.resolve(
          [[path, content(source.commit)] as const, ...otherFiles(source.commit)].map(
            ([path, bytes]) => ({
              path,
              mode: '100644' as const,
              objectId: createHash('sha1')
                .update(`blob ${bytes.length}\0`)
                .update(bytes)
                .digest('hex'),
            }),
          ),
        ),
      readFile: ({ run, path: requested }) =>
        requested.value === path
          ? read(run.source.commit)
          : Promise.resolve(otherFiles(run.source.commit).get(requested.value)),
    };
  }

  public static async workerDependencies(
    this: void,
    directory: string,
    jena: string,
    source: PinnedSourceCodeRepositorySource,
    schema: SirSnapshotSchema,
  ): Promise<
    Omit<
      ConstructorParameters<typeof CanonicalAnalysisRunner>[0],
      'authorize' | 'sessions' | 'jobs' | 'accessDenied' | 'persistenceUnavailable' | 'artifacts'
    > & { readonly artifacts: LocalExtractionArtifacts }
  > {
    const release = await PinnedOntologyRelease.load(join(root, 'packages/ontology'));
    return {
      source,
      artifacts: new LocalExtractionArtifacts(join(directory, 'artifacts')),
      model: 'recorded-codex',
      ontology: new JenaSirOntology(jena, join(root, 'packages/ontology'), release.admission),
      investigable: release.investigation,
      investigation: new PinnedRepositoryInvestigation(root, source, release),
      structure: (
        origin: SourceOrigin,
        files: ReadonlyMap<string, Uint8Array>,
        startedAt: string,
        inventoryPaths: readonly string[],
      ) =>
        new TypeScriptSirAnalysis().extract({
          origin,
          startedAt,
          inventoryPaths,
          files: [...files].map(([path, bytes]) => ({ path, bytes })),
        }),
      workflowEvidence: (origin: SourceOrigin, source: PinnedSourceReader) =>
        new TypeScriptSqlHandoffs(origin, source),
      validate: (candidate: Snapshot) => {
        schema.payload(candidate);
      },
    };
  }
}

const citation = { path, range: WorkerCutoverFixture.anchor('module').range };
const readCallCitation = { path, range: { kind: 'lines', startLine: 5, endLine: 5 } };
const flagCitation = { path, range: { kind: 'lines', startLine: 11, endLine: 11 } };
const unreachableColumn = unreachableBranch.indexOf(deadCall) + 1;
const unreachableCitation = {
  path,
  range: {
    kind: 'columns',
    startLine: 8,
    startColumn: unreachableColumn,
    endLine: 8,
    endColumn: unreachableColumn + deadCall.length - 1,
  },
};

describe.skipIf(jena === undefined)('canonical workspace worker cutover', () => {
  it('resumes one hosted session per revision, seals real source, and compares verified merge endpoints', async () => {
    if (jena === undefined) throw new Error('Apache Jena is required');
    const directory = mkdtempSync(join(tmpdir(), 'narys-cutover-'));
    const connection = await PostgresTestDatabase.create();
    try {
      const { db } = connection;
      await db.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         tracked_branch, initial_revision, configured_by, created_at)
        VALUES ('workspace', 'demo/project', 'demo', 'project', 'https://github.com/demo/project',
          '.', 'main', ${old}, 'owner', 1)`);
      const schema = new SirSnapshotSchema();
      const snapshots = new PostgresSirStore(db, schema);
      const jobs = new PostgresSirJobs(db, snapshots);
      const discovery = new PostgresIntegrationDiscoveryStore(db);
      const workspace = { id: 'workspace', repository: 'demo/project', revision: old };
      const stored = new Map<
        string,
        { receipt: ManagedSemanticReceipt; identity: ManagedSemanticInputs['identity'] }
      >();
      const accessDenied = new Error('test access denial');
      const deniedRevision = '3'.repeat(40);
      const rejectedRevision = '4'.repeat(40);
      const noSourceRevision = '5'.repeat(40);
      const revokedRevision = '6'.repeat(40);
      let rejectAdmission = false;
      let revokeSource = false;
      let interrupted = true;
      const ignore = Buffer.from('/ignored.ts\n');
      const otherFiles = new Map([
        ['.narysignore', ignore],
        ['ignored.ts', Buffer.from('export const ignored = true')],
      ]);
      const ignoredRepo = new Map(otherFiles).set('.narysignore', Buffer.from('/*\n'));
      const source = WorkerCutoverFixture.pinnedSource(
        WorkerCutoverFixture.bytesFor,
        (revision) => {
          if (revision === next && interrupted) {
            interrupted = false;
            return Promise.reject(new PinnedSourceTemporarilyUnavailable());
          }
          return Promise.resolve(WorkerCutoverFixture.bytesFor(revision));
        },
        (revision) => (revision === noSourceRevision ? ignoredRepo : otherFiles),
      );
      const dependencies = await WorkerCutoverFixture.workerDependencies(
        directory,
        jena,
        source,
        schema,
      );
      const start = vi.fn(async (input: ManagedSemanticInputs) => {
        await input.authorize(new AbortController().signal);
        expect(input.files.has('source/example.ts')).toBe(true);
        expect(input.files.has('source/ignored.ts')).toBe(false);
        expect(
          [...input.files.keys()].some((path) =>
            /structural-sir|handles|fact-proposals/.test(path),
          ),
        ).toBe(false);
        if (input.identity.runId.endsWith(prHead))
          throw new ManagedSemanticFailure({
            operation: 'upload',
            certainty: 'rejected',
            code: 'upload-rejected',
          });
        const fingerprint = CanonicalIdentity.sha256(input.identity.runId);
        const existing = stored.get(fingerprint);
        if (existing !== undefined) {
          expect(input.recoverSubmission).toBe(fingerprint);
          return existing.receipt;
        }
        await input.rememberSubmission?.(fingerprint);
        const receipt = {
          version: SEMANTIC_FINDINGS_VERSION,
          sessionId: input.identity.runId,
          environmentId: 'offline',
          fingerprint,
          stageBeforeTurn: false,
        } satisfies ManagedSemanticReceipt;
        stored.set(fingerprint, { receipt, identity: input.identity });
        if (input.identity.runId.endsWith(old))
          throw new ManagedSemanticFailure({
            operation: 'session-creation',
            certainty: 'uncertain',
            code: 'connection-lost',
          });
        return receipt;
      });
      const runner = new CanonicalAnalysisRunner({
        ...dependencies,
        jobs,
        ontology: {
          verify: (...input) =>
            rejectAdmission
              ? Promise.reject(new Error('test mandatory admission failure'))
              : dependencies.ontology.verify(...input),
        },
        authorize: ({ source }) =>
          source.commit === deniedRevision || (revokeSource && source.commit === revokedRevision)
            ? Promise.reject(accessDenied)
            : Promise.resolve(),
        accessDenied: (error) => error === accessDenied,
        persistenceUnavailable: PostgresDatabase.retryable,
        sessions: {
          start,
          stage: () => Promise.resolve('submitted'),
          observe: (receipt) => {
            const session = stored.get(receipt.fingerprint);
            if (session === undefined) throw new Error('Missing test session');
            return Promise.resolve({
              kind: 'completed',
              turnId: 'offline-turn',
              usage: null,
              consumedCents: null,
              findings: session.identity.runId.endsWith(next)
                ? invalidFindings
                : WorkerCutoverFixture.findingsFor(session.identity, true),
            });
          },
          verifyInputs: (receipt, input) => {
            expect(CanonicalIdentity.sha256(input.identity.runId)).toBe(receipt.fingerprint);
            return Promise.resolve();
          },
        },
      });
      const signal = new AbortController().signal;
      const advance = async (now: number, workspaceId = workspace.id) => {
        const job = await jobs.claim(workspaceId, now);
        if (job === undefined) throw new Error('Expected a due canonical job');
        const run: AnalysisRunReference = {
          workspaceId,
          runId: `${workspaceId}/${job.revision}`,
          source: {
            branch: 'main',
            commit: job.revision,
            sourceCodeRepository: {
              id: 'demo/project',
              owner: 'demo',
              name: 'project',
              url: 'https://github.com/demo/project',
            },
          },
        };
        await runner.advance(job, run, signal);
      };
      await jobs.synchronize(workspace, Date.now());
      await advance(Date.now());
      expect(await snapshots.active(workspace.id)).toBeUndefined();
      const pendingScope = await PostgresQuery.first<{
        digest: ArtifactDigest | null;
        coverageDigest: string | null;
      }>(
        db,
        sql`SELECT outcome_json#>>'{evidence,sourceScope,digest}' AS digest,
          outcome_json#>>'{evidence,coverageDigest}' AS "coverageDigest"
          FROM sir_worker_job WHERE workspace_id = ${workspace.id} AND revision_identifier = ${old}`,
      );
      if (pendingScope?.digest == null)
        throw new Error('Missing source scope during session recovery');
      expect(pendingScope.coverageDigest).toBeNull();
      await advance(Date.now() + 6_000);
      await db.execute(sql`CREATE FUNCTION refuse_job_write() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'fixture lock timeout' USING ERRCODE = '55P03'; END; $$`);
      await db.execute(sql`CREATE TRIGGER refuse_job_write BEFORE UPDATE OF state ON sir_worker_job
        FOR EACH ROW WHEN (NEW.state = 'complete') EXECUTE FUNCTION refuse_job_write()`);
      await expect(advance(Date.now() + 6_000)).rejects.toMatchObject({ cause: { code: '55P03' } });
      const retry = await PostgresQuery.first<{
        due: number;
        state: string;
        coverageDigest: string | null;
      }>(
        db,
        sql`
        SELECT lease_expires_at::float8 AS due, state,
          outcome_json#>>'{evidence,coverageDigest}' AS "coverageDigest" FROM sir_worker_job
        WHERE workspace_id = ${workspace.id} AND revision_identifier = ${old}`,
      );
      if (retry === undefined)
        throw new Error('Missing work after the transient database failure.');
      expect(retry.state).toBe('queued');
      expect(retry.coverageDigest).toBeNull();
      expect(await snapshots.active(workspace.id)).toBeUndefined();
      await db.execute(sql`DROP TRIGGER refuse_job_write ON sir_worker_job`);
      await advance(retry.due);
      const initial = await snapshots.active(workspace.id);
      expect(initial?.records.some(({ kind }) => kind === RecordKinds.Callable)).toBe(true);
      expect(initial?.records).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'Component' }),
          expect.objectContaining({ kind: 'Operation' }),
          expect.objectContaining({
            kind: 'AnalysisGap',
            reason: 'source-anchor-invalid',
          }),
        ]),
      );
      expect(
        initial?.records.some((record) => record.semanticDescription === 'Unverified effect.'),
      ).toBe(false);
      expect(initial?.associations).toContainEqual(
        expect.objectContaining({ kind: 'ExposesOperation' }),
      );
      if (initial === undefined) throw new Error('Expected the admitted initial snapshot');
      expect(SourceBindingPolicy.fromRuns(initial.provenance.runs)).toBe('2');
      const operations = initial.records.filter(({ kind }) => kind === RecordKinds.Operation);
      expect(operations.map(({ descriptiveName }) => descriptiveName)).toEqual(['Read balance']);
      const implementationLinks = initial.associations.filter(
        ({ kind }) => kind === AssociationKinds.ImplementedBy,
      );
      expect(implementationLinks).toHaveLength(1);
      expect(
        initial.records.find(({ id }) => id === implementationLinks[0]?.targetId),
      ).toMatchObject({
        kind: RecordKinds.Callable,
        callableName: 'balance',
      });
      expect(initial.records).toContainEqual(
        expect.objectContaining({
          kind: RecordKinds.AnalysisGap,
          subjectId: operations[0]?.id,
          reason: 'capability-citation-unrelated',
        }),
      );
      const sourceScope = await PostgresQuery.first<{
        digest: ArtifactDigest | null;
        included: number;
        excluded: number;
      }>(
        db,
        sql`SELECT outcome_json#>>'{evidence,sourceScope,digest}' AS digest,
          (outcome_json#>>'{evidence,sourceScope,includedFiles}')::int AS included,
          (outcome_json#>>'{evidence,sourceScope,excludedEntries}')::int AS excluded
          FROM sir_worker_job WHERE workspace_id = ${workspace.id} AND revision_identifier = ${old}`,
      );
      if (sourceScope?.digest == null) throw new Error('Missing retained source scope');
      expect(sourceScope.digest).toBe(pendingScope.digest);
      expect({ included: sourceScope.included, excluded: sourceScope.excluded }).toEqual({
        included: 2,
        excluded: 1,
      });
      const retainedScope: unknown = JSON.parse(
        (await dependencies.artifacts.read(sourceScope.digest)).toString(),
      );
      expect(retainedScope).toMatchObject({
        version: 'narys-investigation-scope/v1',
        runId: `${workspace.id}/${old}`,
        workspaceId: workspace.id,
        repositoryId: workspace.repository,
        revision: old,
        inventoryDigest: CanonicalIdentity.sha256(old),
        scope: {
          planned: ['.'],
          configurationBlob: null,
          ignoreBlob: createHash('sha1')
            .update(`blob ${ignore.length}\0`)
            .update(ignore)
            .digest('hex'),
          included: [
            {
              path: '.narysignore',
              sha256: CanonicalIdentity.sha256(ignore),
              bytes: ignore.length,
            },
            {
              path,
              sha256: CanonicalIdentity.sha256(WorkerCutoverFixture.bytesFor(old)),
              bytes: WorkerCutoverFixture.bytesFor(old).length,
            },
          ],
          excluded: [{ inventoryPath: 'ignored.ts', reason: 'ignored' }],
        },
      });
      const coverageFor = async (revision: string): Promise<unknown> => {
        const row = await PostgresQuery.first<{ digest: ArtifactDigest | null }>(
          db,
          sql`SELECT outcome_json#>>'{evidence,coverageDigest}' AS digest
            FROM sir_worker_job WHERE workspace_id = ${workspace.id} AND revision_identifier = ${revision}`,
        );
        if (row?.digest == null) throw new Error('Missing retained coverage evidence');
        return JSON.parse((await dependencies.artifacts.read(row.digest)).toString());
      };
      const verifiedModule = initial?.records.find(
        (record) => record.kind === RecordKinds.SourceModule && record.descriptiveName === path,
      );
      const rejectedFinding = initial?.records.find(
        (record) =>
          record.kind === RecordKinds.AnalysisGap && record.reason === 'source-anchor-invalid',
      );
      if (verifiedModule === undefined || rejectedFinding === undefined)
        throw new Error('Missing canonical evidence for the coverage comparison');
      const accepted: unknown = expect.objectContaining({ id: 'accounts', status: 'bound' });
      const withheld: unknown = expect.objectContaining({
        id: 'unverified',
        status: 'withheld',
        evidenceIds: rejectedFinding.evidenceIds,
      });
      const falseCapability: unknown = expect.objectContaining({
        id: 'encrypt-credit-cards',
        status: 'withheld',
        reason: 'capability-entry-or-implementation-unestablished',
      });
      const unreachableCapability: unknown = expect.objectContaining({
        id: 'unreachable-balance',
        status: 'withheld',
        reason: 'capability-entry-or-implementation-unestablished',
      });
      const reviewedFindings: unknown = expect.arrayContaining([
        accepted,
        withheld,
        falseCapability,
        unreachableCapability,
      ]);
      const boundEvidenceIds: unknown = expect.arrayContaining([...verifiedModule.evidenceIds]);
      const flagSpan = initial.records.find(
        (record) =>
          record.kind === RecordKinds.SourceSpan &&
          record.path === path &&
          record.startLine === 11 &&
          record.endLine === 11,
      );
      expect(flagSpan).toBeDefined();
      const withheldEvidenceIds: unknown = expect.arrayContaining([
        ...rejectedFinding.evidenceIds,
        flagSpan?.id,
      ]);
      const coverage = await coverageFor(old);
      expect(coverage).toMatchObject({
        version: 'narys-investigation-review/v1',
        origin: { repository: workspace.repository, revision: old },
        sourceScopeDigest: sourceScope.digest,
        candidateSnapshotId: initial?.snapshotId,
        findings: reviewedFindings,
        paths: [
          {
            path: '.narysignore',
            compiler: { status: 'unexamined', reason: 'no-structural-module' },
            semantic: { status: 'unexamined', reason: 'no-verified-finding-citation' },
          },
          {
            path,
            compiler: { status: 'recorded', moduleId: verifiedModule.id },
            semantic: {
              status: 'checked-citations',
              boundEvidenceIds,
              withheldEvidenceIds,
            },
          },
        ],
      });
      const assertedFlag: unknown = expect.arrayContaining([flagSpan?.id]);
      expect(coverage).not.toMatchObject({
        paths: [expect.anything(), { semantic: { boundEvidenceIds: assertedFlag } }],
      });
      const scan = await discovery.claimScan(workspace.id, Date.now());
      if (scan === undefined) throw new Error('Canonical snapshot must permit GitHub discovery');
      expect(
        await discovery.finishScan(
          scan,
          {
            frontier: next,
            integrations: [
              {
                branch: 'main',
                committedAt: '2026-12-05T00:00:00Z',
                records: [],
                attribution: {
                  kind: 'branch',
                  reason: 'GitHub verified the first-parent interval.',
                },
                revisions: { before: old, after: next },
              },
            ],
          },
          Date.now(),
        ),
      ).toBe(true);
      await jobs.synchronize(workspace, Date.now());
      await advance(Date.now());
      expect((await snapshots.active(workspace.id))?.snapshotId).toBe(initial?.snapshotId);
      expect(
        await PostgresQuery.first(
          db,
          sql`SELECT state, receipt_json::text AS receipt, lease_token AS lease
        FROM sir_worker_job WHERE workspace_id = ${workspace.id} AND revision_identifier = ${next}`,
        ),
      ).toEqual({
        state: 'queued',
        receipt: null,
        lease: null,
      });
      expect(start).toHaveBeenCalledTimes(2);
      await advance(Date.now() + 6_000);
      expect((await snapshots.active(workspace.id))?.snapshotId).toBe(initial?.snapshotId);
      // The session checkpoint uses the time of its write.
      await advance(Date.now() + 6_000);
      const retainedId = await jobs.snapshot(workspace.id, next);
      if (retainedId === undefined) {
        const job = await PostgresQuery.first(
          db,
          sql`SELECT state, failure, outcome_json FROM sir_worker_job
          WHERE workspace_id = ${workspace.id} AND revision_identifier = ${next}`,
        );
        throw new Error(`Expected the admitted comparison endpoint: ${JSON.stringify(job)}`);
      }
      const retained = await snapshots.find(workspace.id, retainedId);
      expect(
        retained?.records.some(
          (record) =>
            record.kind === RecordKinds.AnalysisGap &&
            record.reason.includes('Semantic artifact validation'),
        ),
      ).toBe(true);
      expect((await snapshots.active(workspace.id))?.snapshotId).toBe(initial?.snapshotId);
      await jobs.synchronize(workspace, Date.now());
      expect((await snapshots.active(workspace.id))?.snapshotId).toBe(initial?.snapshotId);
      expect(await jobs.compareNext(workspace.id)).toBe(true);
      expect(await jobs.compareNext(workspace.id)).toBe(false);
      const comparison = await PostgresQuery.first<{ result: string }>(
        db,
        sql`SELECT result_json::text AS result FROM sir_comparison`,
      );
      const compared = await snapshots.find(workspace.id, retainedId);
      if (compared === undefined) throw new Error('Expected the published comparison target');
      const changes = ['balance', 'read', 'unrelated'].map((name) => {
        const source = initial.records.find(
          (record) => record.kind === RecordKinds.Callable && record.callableName === name,
        );
        const target = compared.records.find(
          (record) => record.kind === RecordKinds.Callable && record.callableName === name,
        );
        if (source === undefined || target === undefined)
          throw new Error(`Missing callable ${name}`);
        return {
          kind: name === 'balance' ? 'modified' : 'unchanged',
          baseline: source.id,
          target: target.id,
        };
      });
      const comparisonResult = z
        .object({
          baseline: z.string(),
          target: z.string(),
          changes: z.array(
            z.object({ kind: z.string(), baseline: z.string(), target: z.string() }),
          ),
        })
        .parse(JSON.parse(comparison?.result ?? 'null'));
      expect(comparisonResult.baseline).toBe(initial.snapshotId);
      expect(comparisonResult.target).toBe(retainedId);
      expect(
        comparisonResult.changes.toSorted((a, b) => a.baseline.localeCompare(b.baseline)),
      ).toEqual(changes.toSorted((a, b) => a.baseline.localeCompare(b.baseline)));
      const completion = await PostgresQuery.first<{
        phase: string;
        recordedSnapshot: string;
        artifact: string;
      }>(
        db,
        sql`SELECT outcome_json#>>'{extraction,phase}' AS phase,
          outcome_json#>>'{extraction,candidateId}' AS "recordedSnapshot",
          outcome_json#>>'{evidence,findings,digest}' AS artifact
          FROM sir_worker_job WHERE workspace_id = ${workspace.id} AND revision_identifier = ${next}`,
      );
      expect(completion).toEqual({
        phase: 'retained',
        recordedSnapshot: retainedId,
        artifact: CanonicalIdentity.sha256(invalidFindings),
      });
      if (completion === undefined || !ArtifactIdentity.isDigest(completion.artifact))
        throw new Error('Missing artifact outcome');
      await expect(dependencies.artifacts.read(completion.artifact)).resolves.toEqual(
        invalidFindings,
      );
      expect(await coverageFor(next)).toMatchObject({
        origin: { repository: workspace.repository, revision: next },
        candidateSnapshotId: retainedId,
        findingsDigest: completion.artifact,
        findings: [],
        paths: [
          {
            path: '.narysignore',
            semantic: { status: 'unexamined', reason: 'semantic-artifact-invalid' },
          },
          { path, semantic: { status: 'unexamined', reason: 'semantic-artifact-invalid' } },
        ],
      });
      expect(stored.size).toBe(2);
      expect(start).toHaveBeenCalledTimes(3);
      const read = new SirWorkspaceReads(new ProjectionWire(), snapshots);
      const access = {
        workspaceId: workspace.id,
        repositoryId: workspace.repository,
        userId: 'owner',
        sessionId: 'test',
        role: 'maintainer' as const,
        bootstrapMaintainer: false,
        repositoryVerifiedAt: 0,
        sessionExpiresAt: Number.MAX_SAFE_INTEGER,
      };
      const initialScene = await read.initial(access);
      expect(initialScene?.request.scope.snapshotId).toBe(initial.snapshotId);
      const component = initial.records.find(({ kind }) => kind === RecordKinds.Component);
      if (initialScene === undefined || component === undefined)
        throw new Error('Expected the published component for capability inspection');
      const capabilityScene = await read.project(access, {
        ...initialScene.request,
        scope: {
          ...initialScene.request.scope,
          anchor: { kind: 'record', recordId: component.id },
          lens: 'capabilities',
          perspective: 'architecture',
        },
        detail: 'overview',
        mode: 'architecture',
      });
      if (capabilityScene?.kind !== 'graph')
        throw new Error('Expected the published capability graph');
      expect(capabilityScene.nodes.map(({ label }) => label)).toContain('Read balance');
      expect(capabilityScene.nodes.map(({ label }) => label)).not.toContain(
        'Encrypt credit card numbers',
      );
      expect(capabilityScene.nodes.map(({ label }) => label)).not.toContain(
        'Report the balance from the fallback',
      );
      const balance = capabilityScene.nodes.find(({ label }) => label === 'Read balance');
      if (balance === undefined) throw new Error('Expected the admitted capability');
      const provenance = vi.fn();
      const inspection = await read.inspect(
        access,
        {
          schemaVersion: capabilityScene.schemaVersion,
          snapshotId: initial.snapshotId,
          sceneId: capabilityScene.sceneId,
          selection: { kind: 'node', id: balance.id },
          section: 'overview',
        },
        () => Promise.resolve(WorkerCutoverFixture.bytesFor(old)),
        undefined,
        undefined,
        provenance,
      );
      const descriptionAssertionId: unknown = expect.stringMatching(/^assertion:[a-f0-9]{64}$/u);
      expect(provenance).toHaveBeenCalledWith({
        policy: '2',
        interpretedLabel: true,
        descriptionAssertionId,
      });
      const capabilityGaps: unknown = expect.arrayContaining([
        expect.objectContaining({ reason: 'capability-citation-unrelated' }),
      ]);
      expect(inspection).toMatchObject({
        section: 'overview',
        data: {
          detail: { kind: 'contract', implementations: [{ label: 'balance' }] },
          gapRecords: capabilityGaps,
        },
      });
      const link = capabilityScene.edges.find(
        (edge) =>
          edge.kind === 'relation' &&
          edge.contributions.some(
            ({ witness }) =>
              witness.kind === 'association' &&
              witness.associationKind === AssociationKinds.ImplementedBy,
          ),
      );
      if (link === undefined) throw new Error('Expected the projected implementation relationship');
      const relationship = {
        schemaVersion: capabilityScene.schemaVersion,
        snapshotId: initial.snapshotId,
        sceneId: capabilityScene.sceneId,
        selection: { kind: 'edge', id: link.id },
      } as const;
      const pinned = () => Promise.resolve(WorkerCutoverFixture.bytesFor(old));
      const relationshipInspection = await read.inspect(
        access,
        { ...relationship, section: 'overview' },
        pinned,
      );
      expect(relationshipInspection).toMatchObject({
        section: 'overview',
        data: {
          gapRecords: capabilityGaps,
          detail: { kind: 'relation', family: 'implementation' },
        },
      });
      const page = { offset: 0, limit: 64 };
      const assertions = await read.inspect(
        access,
        { ...relationship, section: 'assertions', page },
        pinned,
      );
      const assertion =
        assertions?.section === 'assertions'
          ? assertions.page.entries.find(
              (item) =>
                item.kind === 'association' && item.association.id === implementationLinks[0]?.id,
            )
          : undefined;
      if (assertion === undefined)
        throw new Error('Expected the selected implementation assertion');
      const assertionId = assertion.id;
      const supports = await read.inspect(
        access,
        { ...relationship, section: 'supports', page, assertionId },
        pinned,
      );
      const support =
        supports?.section === 'supports'
          ? supports.page.entries.find(({ run }) => run.producer === SourceBindingPolicy.producer)
          : undefined;
      if (support === undefined) throw new Error('Expected the source-analysis support');
      const selectedSupport = { kind: 'support', assertionId, supportId: support.id } as const;
      const evidence = await read.inspect(
        access,
        { ...relationship, section: 'evidence', page, citation: selectedSupport },
        pinned,
      );
      const allocation =
        evidence?.section === 'evidence'
          ? evidence.page.entries.find(({ startLine, endLine }) => startLine === 4 && endLine === 4)
          : undefined;
      if (allocation === undefined) throw new Error('Expected the decisive account allocation');
      const excerpt = await read.inspect(
        access,
        {
          ...relationship,
          section: 'source',
          citation: selectedSupport,
          evidenceId: allocation.id,
        },
        pinned,
      );
      expect(excerpt).toMatchObject({
        section: 'source',
        data: { status: 'verified', excerpt: 'new Account()' },
      });
      const unrelatedCallable = initial.records.find(
        (record) => record.kind === RecordKinds.Callable && record.callableName === 'unrelated',
      );
      const [unrelatedEvidence] = unrelatedCallable?.evidenceIds ?? [];
      if (unrelatedCallable === undefined || unrelatedEvidence === undefined)
        throw new Error('Expected the unrelated source callable');
      await expect(
        read.inspect(
          access,
          {
            schemaVersion: capabilityScene.schemaVersion,
            snapshotId: initial.snapshotId,
            sceneId: capabilityScene.sceneId,
            selection: { kind: 'edge', id: link.id },
            section: 'source',
            citation: { kind: 'record', recordId: unrelatedCallable.id },
            evidenceId: unrelatedEvidence,
          },
          () => Promise.resolve(WorkerCutoverFixture.bytesFor(old)),
        ),
      ).rejects.toThrow('Record is absent from the selection');
      await expect(
        read.initial({ ...access, repositoryId: 'unrelated/private' }),
      ).resolves.toBeUndefined();
      expect(await read.comparisons(access)).toHaveLength(1);
      const prComparison = { before: old, after: prHead };
      await db.execute(sql`UPDATE merge_integration SET integration = jsonb_set(jsonb_set(integration, '{attribution,kind}', '"pull-request"'),
        '{comparisonRevisions}', ${JSON.stringify(prComparison)}::jsonb) WHERE workspace_id = ${workspace.id}`);
      expect(await read.comparisons(access)).toHaveLength(0);
      await jobs.synchronize(workspace, Date.now());
      await advance(Date.now());
      const historicalId = await jobs.snapshot(workspace.id, prHead);
      if (historicalId === undefined) throw new Error('Expected admitted partial PR head');
      expect((await snapshots.find(workspace.id, historicalId))?.records).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'AnalysisGap',
            reason: 'The managed semantic analysis ended before producing an admissible result.',
          }),
        ]),
      );
      expect(await jobs.compareNext(workspace.id)).toBe(true);
      expect(await read.comparisons(access)).toMatchObject([
        { comparison: { target: await jobs.snapshot(workspace.id, prHead) } },
      ]);
      expect((await snapshots.active(workspace.id))?.snapshotId).toBe(initial?.snapshotId);
      expect(
        await PostgresQuery.first(
          db,
          sql`SELECT receipt_json::text AS receipt, submission_digest AS submission,
        outcome_json#>>'{evidence,provider,code}' AS diagnostic
        FROM sir_worker_job WHERE workspace_id = ${workspace.id} AND revision_identifier = ${prHead}`,
        ),
      ).toEqual({ receipt: null, submission: null, diagnostic: 'upload-rejected' });
      const withoutArchitecture = 'without-architecture';
      const initialInvestigation = async (id: string, revision: string) => {
        await db.execute(sql`INSERT INTO architecture_workspace
          (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
           tracked_branch, initial_revision, configured_by, created_at)
          VALUES (${id}, 'demo/project', 'demo', 'project', 'https://github.com/demo/project',
            '.', 'main', ${revision}, 'owner', 1)`);
        await jobs.synchronize({ ...workspace, id, revision }, Date.now());
      };
      await initialInvestigation(withoutArchitecture, empty);
      await advance(Date.now(), withoutArchitecture);
      await advance(Date.now() + 6_000, withoutArchitecture);
      expect(await snapshots.active(withoutArchitecture)).toBeUndefined();
      expect(await snapshots.initialStatus(withoutArchitecture, workspace.repository)).toBe(
        'failed',
      );
      await jobs.synchronize(
        { ...workspace, id: withoutArchitecture, revision: empty },
        Date.now(),
      );
      expect(await snapshots.active(withoutArchitecture)).toBeUndefined();
      await initialInvestigation('denied', deniedRevision);
      const beforeDenial = start.mock.calls.length;
      await advance(Date.now(), 'denied');
      expect(start).toHaveBeenCalledTimes(beforeDenial);
      expect(
        await PostgresQuery.first(
          db,
          sql`SELECT failure FROM sir_worker_job WHERE workspace_id = 'denied'`,
        ),
      ).toEqual({ failure: 'source-access-denied' });
      await initialInvestigation('no-eligible-source', noSourceRevision);
      await advance(Date.now(), 'no-eligible-source');
      expect(start).toHaveBeenCalledTimes(beforeDenial);
      expect(
        await PostgresQuery.first(
          db,
          sql`SELECT failure,
          (outcome_json#>>'{evidence,sourceScope,includedFiles}')::int AS included,
          (outcome_json#>>'{evidence,sourceScope,excludedEntries}')::int AS excluded
          FROM sir_worker_job WHERE workspace_id = 'no-eligible-source'`,
        ),
      ).toEqual({ failure: 'no-eligible-source', included: 0, excluded: 3 });
      await initialInvestigation('revoked', revokedRevision);
      await advance(Date.now(), 'revoked');
      const revokedScope = await PostgresQuery.first<{ digest: ArtifactDigest | null }>(
        db,
        sql`SELECT outcome_json#>>'{evidence,sourceScope,digest}' AS digest
          FROM sir_worker_job WHERE workspace_id = 'revoked'`,
      );
      if (revokedScope?.digest == null) throw new Error('Missing submitted source scope');
      revokeSource = true;
      await advance(Date.now() + 6_000, 'revoked');
      expect(start).toHaveBeenCalledTimes(beforeDenial + 1);
      expect(
        await PostgresQuery.first(
          db,
          sql`SELECT failure,
          outcome_json#>>'{evidence,sourceScope,digest}' AS digest
          FROM sir_worker_job WHERE workspace_id = 'revoked'`,
        ),
      ).toEqual({ failure: 'source-access-denied', digest: revokedScope.digest });
      await initialInvestigation('unadmitted', rejectedRevision);
      await advance(Date.now(), 'unadmitted');
      rejectAdmission = true;
      await advance(Date.now() + 6_000, 'unadmitted');
      expect(await snapshots.active('unadmitted')).toBeUndefined();
      expect(await jobs.snapshot('unadmitted', rejectedRevision)).toBeUndefined();
      expect(
        await PostgresQuery.first(
          db,
          sql`SELECT failure FROM sir_worker_job WHERE workspace_id = 'unadmitted'`,
        ),
      ).toEqual({ failure: 'mandatory-admission-failed' });
      await expect(
        new RecordedSnapshotEvidence().read({
          workspaceId: workspace.id,
          databaseUrl: connection.connectionString,
          revision: prHead,
        }),
      ).resolves.toMatchObject({
        output: {
          revision: prHead,
          snapshotId: await jobs.snapshot(workspace.id, prHead),
          outcome: { evidence: { sourceScope: { includedFiles: 2, excludedEntries: 1 } } },
          coverage: { byAnalysis: { semantics: { partial: 1 } } },
        },
      });
    } finally {
      await connection.close();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 60_000);

  it('resumes an earlier source failure while an independent merge stays readable at its exact pins', async () => {
    if (jena === undefined) throw new Error('Apache Jena is required');
    const directory = mkdtempSync(join(tmpdir(), 'narys-cutover-continuity-'));
    const connection = await PostgresTestDatabase.create();
    let now = Date.parse('2026-12-05T00:00:00Z');
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const { db } = connection;
      const workspace = { id: 'workspace', repository: 'demo/project', revision: old };
      await db.execute(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         tracked_branch, initial_revision, configured_by, created_at)
        VALUES ('workspace', 'demo/project', 'demo', 'project', 'https://github.com/demo/project',
          '.', 'main', ${old}, 'owner', ${now})`);
      const schema = new SirSnapshotSchema();
      const snapshots = new PostgresSirStore(db, schema);
      const jobs = new PostgresSirJobs(db, snapshots);
      const discovery = new PostgresIntegrationDiscoveryStore(db);
      const earlier = next;
      const dependent = 'c'.repeat(40);
      const later = 'd'.repeat(40);
      const independent = { before: '6'.repeat(40), after: '7'.repeat(40) };
      const content = (revision: string) =>
        Buffer.from(
          `export class Account { balance() { return ${Number.parseInt(revision.slice(0, 1), 16)} } }`,
        );
      let restored = false;
      const source = WorkerCutoverFixture.pinnedSource(content, (revision) =>
        revision === earlier && !restored
          ? Promise.reject(new PinnedSourceTemporarilyUnavailable())
          : Promise.resolve(content(revision)),
      );
      const sessions = new Map<string, ManagedSemanticInputs['identity']>();
      const managed: ManagedSemanticDiscovery = {
        start: async (input, signal) => {
          await input.authorize(signal);
          const fingerprint = CanonicalIdentity.sha256(input.identity.runId);
          expect(sessions.has(fingerprint)).toBe(false);
          await input.rememberSubmission?.(fingerprint);
          sessions.set(fingerprint, input.identity);
          return {
            version: SEMANTIC_FINDINGS_VERSION,
            sessionId: input.identity.runId,
            environmentId: 'offline',
            fingerprint,
            stageBeforeTurn: false,
          };
        },
        stage: () => Promise.reject(new Error('The recorded session already completed staging')),
        observe: (receipt) => {
          const identity = sessions.get(receipt.fingerprint);
          if (identity === undefined) throw new Error('Missing recorded session');
          return Promise.resolve({
            kind: 'completed',
            turnId: 'offline-turn',
            usage: null,
            consumedCents: null,
            findings: WorkerCutoverFixture.findingsFor(identity),
          });
        },
        verifyInputs: (receipt, input) => {
          expect(CanonicalIdentity.sha256(input.identity.runId)).toBe(receipt.fingerprint);
          return Promise.resolve();
        },
      };
      const runner = new CanonicalAnalysisRunner({
        ...(await WorkerCutoverFixture.workerDependencies(directory, jena, source, schema)),
        jobs,
        sessions: managed,
        authorize: () => Promise.resolve(),
      });
      const signal = new AbortController().signal;
      const tick = async () => {
        await jobs.synchronize(workspace, now);
        if (await jobs.compareNext(workspace.id)) return 'comparison';
        const job = await jobs.claim(workspace.id, now);
        if (job === undefined) return undefined;
        await runner.advance(
          job,
          {
            workspaceId: workspace.id,
            runId: `${workspace.id}/${job.revision}`,
            source: {
              branch: 'main',
              commit: job.revision,
              sourceCodeRepository: {
                id: workspace.repository,
                owner: 'demo',
                name: 'project',
                url: 'https://github.com/demo/project',
              },
            },
          },
          signal,
        );
        return job.revision;
      };
      const drain = async () => {
        const advanced: string[] = [];
        for (let operation = await tick(); operation !== undefined; operation = await tick())
          advanced.push(operation);
        return advanced.sort();
      };
      const initialRead = async () => (await snapshots.active(workspace.id))?.snapshotId;
      const status = async () =>
        await PostgresQuery.first<{
          state: string;
          receipt: string | null;
          due: number;
          lease: string | null;
        }>(
          db,
          sql`
          SELECT state, receipt_json::text AS receipt, next_attempt_at::float8 AS due, lease_token AS lease
          FROM sir_worker_job WHERE workspace_id = ${workspace.id} AND revision_identifier = ${earlier}
        `,
        );
      const read = new SirWorkspaceReads(new ProjectionWire(), snapshots);
      const access = {
        workspaceId: workspace.id,
        repositoryId: workspace.repository,
        userId: 'owner',
        sessionId: 'test',
        role: 'maintainer' as const,
        bootstrapMaintainer: false,
        repositoryVerifiedAt: 0,
        sessionExpiresAt: Number.MAX_SAFE_INTEGER,
      };
      const committedAt = new Date(now).toISOString();
      const branchEvidence = {
        kind: 'branch',
        reason: 'GitHub verified the first-parent interval.',
      } as const;
      const interval = (before: string, after: string) => ({
        branch: 'main',
        committedAt,
        records: [],
        revisions: { before, after },
        attribution: branchEvidence,
      });

      expect(await tick()).toBe(old);
      now += 5_000;
      expect(await tick()).toBe(old);
      const initial = await initialRead();
      if (initial === undefined) throw new Error('Missing initial admitted SIR');
      const firstScan = await discovery.claimScan(workspace.id, now);
      if (firstScan === undefined) throw new Error('Missing earlier branch scan');
      expect(
        await discovery.finishScan(
          firstScan,
          { frontier: earlier, integrations: [interval(old, earlier)] },
          now,
        ),
      ).toBe(true);

      const nextScan = await PostgresQuery.first<{ at: number }>(
        db,
        sql`SELECT next_scan_at::float8 AS at FROM merge_scan WHERE workspace_id = ${workspace.id}`,
      );
      if (nextScan === undefined) throw new Error('Missing next branch scan time');
      now = nextScan.at;
      expect(await tick()).toBe(earlier);
      expect(await status()).toEqual({
        state: 'queued',
        receipt: null,
        due: now + 5_000,
        lease: null,
      });
      expect(sessions.size).toBe(1);

      const secondScan = await discovery.claimScan(workspace.id, now);
      if (secondScan === undefined) throw new Error('Missing later branch scan');
      expect(
        await discovery.finishScan(
          secondScan,
          {
            frontier: later,
            integrations: [
              interval(earlier, dependent),
              {
                ...interval(dependent, later),
                comparisonRevisions: independent,
                attribution: {
                  kind: 'pull-request',
                  number: 2,
                  title: 'Update account balances',
                  url: 'https://github.com/demo/project/pull/2',
                },
              },
            ],
          },
          now,
        ),
      ).toBe(true);

      const laterJobs = [dependent, later, independent.before, independent.after];
      expect(await drain()).toEqual(laterJobs.toSorted());
      expect(await read.comparisons(access)).toEqual([]);
      now += 5_000;
      expect(await tick()).toBe(later);
      const future = await jobs.snapshot(workspace.id, later);
      if (future === undefined) throw new Error('Missing later admitted SIR');
      expect(await initialRead()).toBe(initial);
      expect(await drain()).toEqual(
        [...laterJobs.filter((revision) => revision !== later), earlier, 'comparison'].sort(),
      );
      expect(await status()).toEqual({
        state: 'queued',
        receipt: null,
        due: now + 5_000,
        lease: null,
      });
      expect(await jobs.snapshot(workspace.id, earlier)).toBeUndefined();
      expect(sessions.size).toBe(5);
      const beforeRecovery = await read.comparisons(access);
      if (!Array.isArray(beforeRecovery)) throw new Error('Missing published comparison');
      const independentComparison: unknown = beforeRecovery[0];
      expect(beforeRecovery).toMatchObject([
        {
          comparison: {
            baseline: await jobs.snapshot(workspace.id, independent.before),
            target: await jobs.snapshot(workspace.id, independent.after),
            changes: [{ kind: 'modified' }],
          },
        },
      ]);
      expect((await read.initial(access))?.request.scope.snapshotId).toBe(initial);

      restored = true;
      now += 5_000;
      expect(await tick()).toBe(earlier);
      now += 5_000;
      expect(await tick()).toBe(earlier);
      expect(await initialRead()).toBe(initial);
      const recovered = await jobs.snapshot(workspace.id, earlier);
      if (recovered === undefined) throw new Error('Missing recovered admitted SIR');
      expect(await tick()).toBe('comparison');
      expect(await initialRead()).toBe(initial);
      expect(await tick()).toBe('comparison');
      expect(await initialRead()).toBe(initial);
      expect(await tick()).toBeUndefined();
      expect((await read.initial(access))?.request.scope.snapshotId).toBe(future);
      expect((await snapshots.find(workspace.id, initial))?.snapshotId).toBe(initial);
      const comparisons = await read.comparisons(access);
      expect(comparisons).toHaveLength(3);
      expect(comparisons).toContainEqual(independentComparison);
      const recoveredInterval: unknown = expect.objectContaining({
        baseline: initial,
        target: recovered,
      });
      const dependentInterval: unknown = expect.objectContaining({
        baseline: recovered,
        target: await jobs.snapshot(workspace.id, dependent),
      });
      expect(comparisons).toContainEqual(
        expect.objectContaining({ comparison: recoveredInterval }),
      );
      expect(comparisons).toContainEqual(
        expect.objectContaining({ comparison: dependentInterval }),
      );
      expect(sessions.size).toBe(6);
      expect(await drain()).toEqual([]);
    } finally {
      clock.mockRestore();
      await connection.close();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 60_000);
});
