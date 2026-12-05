import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import NarysExtractionProvider from '../../evals/extraction/narys-provider';
import type {
  AnalysisRunReference,
  ArtifactDigest,
} from '../../src/feature/architecture/application/repository-analysis-contract';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { CanonicalAnalysisRunner } from '../../src/feature/architecture/infrastructure/runtime/canonical-analysis-runner';
import { SqliteIntegrationDiscoveryStore } from '../../src/feature/architecture/infrastructure/stores/integration-discovery-sqlite';
import { CanonicalIdentity } from '../../src/feature/semantic-model/domain/canonical-identity';
import type { FactProposalBatch } from '../../src/feature/semantic-model/domain/fact-proposals';
import { SirSemanticNaming } from '../../src/feature/semantic-model/domain/sir-semantic-naming';
import { SirWorkspaceReads } from '../../src/feature/semantic-model/application/projection/sir-workspace-reads';
import { sirPins } from '../../src/feature/semantic-model/domain/generated/sir-pins';
import { JenaSirOntology } from '../../src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology';
import { PinnedOntologyRelease } from '../../src/feature/semantic-model/infrastructure/ontology/pinned-ontology-release';
import { LocalExtractionArtifacts } from '../../src/feature/architecture/infrastructure/analysis/local-extraction-artifacts';
import { SqliteSirJobs } from '../../src/feature/semantic-model/infrastructure/persistence/sqlite-sir-jobs';
import { SqliteSirStore } from '../../src/feature/semantic-model/infrastructure/persistence/sqlite-sir-store';
import { SirSnapshotSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { ProjectionWire } from '../../src/feature/semantic-model/infrastructure/serialization/projection-wire';

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const old = 'a'.repeat(40);
const next = 'b'.repeat(40);
const prHead = 'e'.repeat(40);
const jena = process.env.NARYS_JENA_BIN;
const path = 'example.ts';
const modules = [
  'software',
  'backend',
  'frontend',
  'sql_database',
  'auth',
  'background_work_and_events',
  'nextjs_app_router',
  'backend_sql_bridge',
  'frontend_backend_bridge',
  'auth_backend_bridge',
];

describe.skipIf(jena === undefined)('canonical workspace worker cutover', () => {
  it('resumes one hosted session per revision, seals real source, and compares verified merge endpoints', async () => {
    if (jena === undefined) throw new Error('Apache Jena is required');
    const directory = mkdtempSync(join(tmpdir(), 'narys-cutover-'));
    const file = join(directory, 'narys.sqlite');
    SqliteMigrations.apply(file);
    const connection = SqliteDatabase.open(file);
    try {
      const { db } = connection;
      db.run(sql`INSERT INTO architecture_workspace
        (id, repository_id, repository_owner, repository_name, repository_url, selected_path,
         tracked_branch, initial_revision, configured_by, created_at)
        VALUES ('workspace', 'demo/project', 'demo', 'project', 'https://github.com/demo/project',
          '.', 'main', ${old}, 'owner', 1)`);
      const snapshots = new SqliteSirStore(db, new SirSnapshotSchema());
      const jobs = new SqliteSirJobs(db, snapshots);
      const discovery = new SqliteIntegrationDiscoveryStore(db);
      const workspace = { id: 'workspace', repository: 'demo/project', revision: old };
      const authorize = () => Promise.resolve();
      const started = new Set<string>();
      let firstFacts: FactProposalBatch | undefined;
      const ontology = new JenaSirOntology(jena, join(root, 'docs/ontology'), {
        software: {
          graph: {
            path: 'software/ontology.ttl',
            sha256: 'e85a7a8e575f4fd0f2a29b00b3bb73210e7828fba33c9db18bebf8e41263fdcc',
          },
          shapes: {
            path: 'software/shapes.ttl',
            sha256: 'c4ce6f1300d35ade6ed6db906bc770923d5ad65f911bbfea9ee90c4de83d4278',
          },
          integrity: [
            {
              path: 'software/queries/relationship-integrity-violations.rq',
              sha256: 'beca4111bb02ed22b9a483d5da7bc79d742083176ae0c98c9f4cc7e75629295c',
            },
          ],
        },
      });
      const runner = new CanonicalAnalysisRunner({
        root,
        artifacts: new LocalExtractionArtifacts(join(directory, 'artifacts')),
        release: await PinnedOntologyRelease.load(join(root, 'docs/ontology')),
        jobs,
        authorize,
        model: 'recorded-codex',
        ontology,
        source: {
          inventory: () =>
            Promise.resolve(CanonicalIdentity.sha256(path) as unknown as ArtifactDigest),
          readInventory: () =>
            Promise.resolve([{ path, mode: '100644', objectId: 'c'.repeat(40) }]),
          readFile: ({ run }) =>
            Promise.resolve(
              Buffer.from(
                run.source.commit === old
                  ? 'export class Account { balance() { return 1 } }'
                  : 'export class Account { balance() { return 2 } }',
              ),
            ),
        },
        sessions: {
          start: (input) => {
            expect(input.files.has('source/example.ts')).toBe(true);
            expect(started.has(input.runId)).toBe(false);
            started.add(input.runId);
            if (input.runId.endsWith(old)) {
              const structural = input.files.get('inputs/structural-sir/snapshot.json');
              if (structural === undefined) throw new Error('Expected the staged SIR');
              const naming = new SirSemanticNaming(
                new SirSnapshotSchema().decode(Buffer.from(structural).toString()),
              );
              const task = naming.task();
              const component = task?.slots.find((slot) => slot.kinds.includes('Component'));
              const operation = task?.slots.find((slot) => slot.kinds.includes('Operation'));
              const predicate = task?.literals[0]?.iri;
              if (
                task === undefined ||
                component === undefined ||
                operation === undefined ||
                predicate === undefined
              )
                throw new Error('Expected the evidence-backed Software grant');
              const witness = (anchor: string) => {
                const handle = naming.handles().records.find((entry) => entry.handle === anchor)
                  ?.evidenceHandles[0];
                if (handle === undefined) throw new Error('Expected an anchor witness');
                return handle;
              };
              firstFacts = {
                taskId: task.taskId,
                proposals: [
                  {
                    kind: 'proposeRecord',
                    recordKind: 'Component',
                    handle: component.handle,
                    anchorHandle: component.anchor,
                    contextHandle: null,
                    evidenceHandles: [witness(component.anchor)],
                  },
                  {
                    kind: 'proposeRecord',
                    recordKind: 'Operation',
                    handle: operation.handle,
                    anchorHandle: operation.anchor,
                    contextHandle: null,
                    evidenceHandles: [witness(operation.anchor)],
                  },
                  {
                    kind: 'assertAssociation',
                    associationKind: 'ExposesOperation',
                    sourceHandle: component.handle,
                    targetHandle: operation.handle,
                    contextHandle: null,
                    evidenceHandles: [witness(operation.anchor)],
                  },
                  {
                    kind: 'assertLiteral',
                    subjectHandle: component.handle,
                    predicateIri: predicate,
                    value: 'Unsupported description',
                    contextHandle: null,
                    evidenceHandles: [witness(operation.anchor)],
                  },
                ],
              };
            }
            const fingerprint = CanonicalIdentity.sha256(input.runId);
            input.rememberSubmission?.(fingerprint);
            return Promise.resolve({ sessionId: input.runId, fingerprint, taskIds: input.taskIds });
          },
          observe: (receipt) => {
            if (receipt.sessionId.endsWith(prHead))
              return Promise.resolve({ kind: 'unavailable', reason: 'session-budget-reached' });
            return Promise.resolve({
              kind: 'completed',
              usage: null,
              consumedCents: null,
              artifacts: new Map([
                [
                  'ontology-selection.json',
                  Buffer.from(
                    JSON.stringify({
                      federationDigest: sirPins.federationSha256,
                      selections: modules.map((ontologyId) => ({
                        ontologyId,
                        applicability: ontologyId === 'software' ? 'applicable' : 'undetermined',
                        rationale: 'Pinned ontology selection.',
                        evidenceHandles: [],
                      })),
                    }),
                  ),
                ],
                [
                  'coverage-report.json',
                  Buffer.from(
                    receipt.sessionId.endsWith(next)
                      ? '{ invalid coverage'
                      : JSON.stringify({
                          taskReports: receipt.taskIds.map((taskId) => ({
                            taskId,
                            status: 'submitted',
                          })),
                          limitations: [],
                        }),
                  ),
                ],
                ...receipt.taskIds.map(
                  (taskId) =>
                    [
                      `fact-proposals/${taskId}.json`,
                      Buffer.from(
                        JSON.stringify(
                          receipt.sessionId.endsWith(old) ? firstFacts : { taskId, proposals: [] },
                        ),
                      ),
                    ] as const,
                ),
              ]),
            });
          },
          verifyInputs: (input, receipt) =>
            expect(CanonicalIdentity.sha256(input.runId)).toBe(receipt.fingerprint),
        },
      });
      const signal = new AbortController().signal;
      const advance = async (now: number) => {
        const job = jobs.claim(workspace.id, now);
        if (job === undefined) throw new Error('Expected a due canonical job');
        const run: AnalysisRunReference = {
          workspaceId: workspace.id,
          runId: `${workspace.id}/${job.revision}`,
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
      jobs.synchronize(workspace, Date.now());
      await advance(Date.now());
      expect(snapshots.active(workspace.id)).toBeUndefined();
      await advance(Date.now() + 6_000);
      const initial = snapshots.active(workspace.id);
      expect(initial?.records.some(({ kind }) => kind === 'Callable')).toBe(true);
      expect(initial?.records).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'Component' }),
          expect.objectContaining({ kind: 'Operation' }),
          expect.objectContaining({
            kind: 'AnalysisGap',
            reason: 'Semantic reconciliation withheld unverified or conflicting proposals.',
          }),
        ]),
      );
      expect(
        initial?.records.some((record) => record.descriptiveName === 'Unsupported description'),
      ).toBe(false);
      expect(initial?.associations).toContainEqual(
        expect.objectContaining({ kind: 'ExposesOperation' }),
      );
      const scan = discovery.claimScan(workspace.id, Date.now());
      if (scan === undefined) throw new Error('Canonical snapshot must permit GitHub discovery');
      expect(
        discovery.finishScan(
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
      jobs.synchronize(workspace, Date.now());
      await advance(Date.now());
      expect(snapshots.active(workspace.id)?.snapshotId).toBe(initial?.snapshotId);
      await advance(Date.now() + 6_000);
      const published = snapshots.active(workspace.id);
      expect(published?.snapshotId).not.toBe(initial?.snapshotId);
      expect(
        published?.records.some(
          (record) =>
            record.kind === 'AnalysisGap' && record.reason.includes('Semantic artifact validation'),
        ),
      ).toBe(true);
      const rejected = new LocalExtractionArtifacts(join(directory, 'artifacts'));
      const rejectedBytes = Buffer.from('{ invalid coverage');
      const gap = published?.records.find(
        (record) =>
          record.kind === 'AnalysisGap' && record.reason.includes('Semantic artifact validation'),
      );
      const [, , manifest] = JSON.parse(gap?.identity.key ?? '[]') as string[];
      if (manifest === undefined) throw new Error('Rejected artifact manifest is missing.');
      const manifestBytes = await rejected.read(manifest as ArtifactDigest);
      expect(manifestBytes.toString()).toContain(CanonicalIdentity.sha256(rejectedBytes));
      expect(jobs.compareNext(workspace.id)).toBe(true);
      expect(jobs.compareNext(workspace.id)).toBe(false);
      const comparison = db.get<{ result: string }>(
        sql`SELECT result_json AS result FROM sir_comparison`,
      );
      expect(JSON.parse(comparison?.result ?? 'null')).toMatchObject({
        baseline: initial?.snapshotId,
        target: published?.snapshotId,
        changes: [{ kind: 'modified' }],
      });
      const completion = db.get<{ phase: string; recordedSnapshot: string }>(
        sql`SELECT json_extract(receipt_json, '$.outcome.phase') AS phase,
          json_extract(receipt_json, '$.outcome.candidateId') AS recordedSnapshot
          FROM sir_worker_job WHERE workspace_id = ${workspace.id} AND revision_identifier = ${next}`,
      );
      expect(completion).toEqual({ phase: 'published', recordedSnapshot: published?.snapshotId });
      expect(started.size).toBe(2);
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
      expect((await read.initial(access))?.request.scope.snapshotId).toBe(published?.snapshotId);
      await expect(
        read.initial({ ...access, repositoryId: 'unrelated/private' }),
      ).resolves.toBeUndefined();
      expect(read.comparisons(access)).toHaveLength(1);
      const prComparison = { before: old, after: prHead };
      db.run(sql`UPDATE merge_integration SET integration = json_set(integration,
        '$.attribution.kind', 'pull-request', '$.comparisonRevisions', json(${JSON.stringify(prComparison)})
      ) WHERE workspace_id = ${workspace.id}`);
      expect(read.comparisons(access)).toHaveLength(0);
      jobs.synchronize(workspace, Date.now());
      await advance(Date.now());
      await advance(Date.now() + 6_000);
      const historicalId = jobs.snapshot(workspace.id, prHead);
      if (historicalId === undefined) throw new Error('Expected admitted partial PR head');
      expect(snapshots.find(workspace.id, historicalId)?.records).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'AnalysisGap',
            reason: 'The managed semantic analysis ended before producing an admissible result.',
          }),
        ]),
      );
      expect(jobs.compareNext(workspace.id)).toBe(true);
      expect(read.comparisons(access)).toMatchObject([
        { comparison: { target: jobs.snapshot(workspace.id, prHead) } },
      ]);
      expect(snapshots.active(workspace.id)?.snapshotId).toBe(published?.snapshotId);
      vi.stubEnv('NARYS_EVAL_NARYS_WORKSPACE', workspace.id);
      vi.stubEnv('NARYS_EVAL_NARYS_DATABASE', file);
      vi.stubEnv('NARYS_EVAL_NARYS_REVISION', prHead);
      try {
        await expect(
          new NarysExtractionProvider().callApi('', { vars: { dataset: 'narys' } }),
        ).resolves.toMatchObject({
          output: { revision: prHead, snapshotId: jobs.snapshot(workspace.id, prHead) },
        });
      } finally {
        vi.unstubAllEnvs();
      }
    } finally {
      connection.close();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 30_000);
});
