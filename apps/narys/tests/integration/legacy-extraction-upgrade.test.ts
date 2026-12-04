import { sql } from 'drizzle-orm';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { ExtractionAdmission } from '../../src/feature/architecture/application/extraction-admission';
import { RepositoryExtraction } from '../../src/feature/architecture/application/repository-analysis';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
  OnboardingMode,
} from '../../src/feature/architecture/domain/repository-analysis';
import { LocalExtractionArtifacts } from '../../src/feature/architecture/infrastructure/analysis/local-extraction-artifacts';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  repositoryAnalysisRun,
  repositoryExtraction,
  repositoryMapPublication,
  repositoryMapStage,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { SqliteExtractionStore } from '../../src/feature/architecture/infrastructure/stores/extraction-store-sqlite';
import { firstMapFixture } from '../fixtures/first-map';

it.each([
  'without cursor',
  'without seal',
  'with pre-amendment seal',
  'with a sealed whole-file cursor',
])('holds unfinished first-map work %s', async (checkpoint) => {
  const temp = await mkdtemp(join(tmpdir(), 'narys-legacy-completion-witness-'));
  const path = join(temp, 'workspace.sqlite');
  const migrations = join(temp, 'migrations');
  try {
    await cp(
      new URL('../../src/feature/architecture/infrastructure/migrations/sqlite/', import.meta.url),
      migrations,
      { recursive: true },
    );
    const journal = join(migrations, 'meta', '_journal.json');
    const data = z
      .object({ entries: z.array(z.object({ idx: z.number() }).passthrough()) })
      .passthrough()
      .parse(JSON.parse(await readFile(journal, 'utf8')));
    data.entries = data.entries.filter(({ idx }) => idx <= 12);
    await writeFile(journal, JSON.stringify(data));
    const old = SqliteDatabase.openForMigration(path);
    const artifacts = new LocalExtractionArtifacts(temp);
    const digest = () => artifacts.write(Buffer.from('fixture'));
    const workspaceId = 'repository-workflow';
    const repositoryId = 'fixture/workflows';
    const runId = 'workflow-run';
    const commit = 'a'.repeat(40);
    const now = Date.now();
    const registry = await digest();
    const { map, scopes } = firstMapFixture({ workspaceId, repositoryId, commit });
    const records = await artifacts.write(Buffer.from(JSON.stringify(map)));
    try {
      migrate(old.db, { migrationsFolder: migrations });
      old.db
        .insert(architectureWorkspace)
        .values({
          id: workspaceId,
          repositoryId,
          repositoryOwner: 'fixture',
          repositoryName: 'workflows',
          repositoryUrl: 'https://github.com/fixture/workflows',
          selectedPath: '.',
          initialRevision: commit,
          trackedBranch: 'main',
          configuredBy: 'fixture',
          createdAt: now,
        })
        .run();
      const coverage = JSON.stringify([
        {
          project: 'src',
          status: AnalysisScopeStatus.Checked,
          reason: null,
          index: await digest(),
        },
      ]);
      old.db.run(sql`
        INSERT INTO repository_analysis_run
          (id, workspace_id, "commit", status, phase, next_attempt_at, inventory_digest, index_digest, coverage)
        VALUES (${runId}, ${workspaceId}, ${commit}, ${AnalysisScopeStatus.Checked}, ${AnalysisPhase.Index},
                ${now}, ${await digest()}, ${await digest()}, ${coverage})
      `);
      const legacyScopes = scopes.map((scope, index) => ({
        ...scope,
        index: registry,
        policyChecked: true,
        sessionId: 'old-session',
        turnId: 'old-turn',
        records: index === 0 ? records : null,
        ...(checkpoint !== 'without cursor' && {
          investigationProgress: {
            ordinal: 1,
            sourceOffset: 4,
            firstGap: null,
            ...(checkpoint === 'with pre-amendment seal' && { plan: registry }),
            ...(checkpoint === 'with a sealed whole-file cursor' && {
              plan: registry,
              version: 2 as const,
            }),
          },
        }),
      }));
      old.db.run(
        sql`INSERT INTO repository_extraction (run_id, registry_digest, next_attempt_at, scopes) VALUES (${runId}, ${registry}, ${now}, ${JSON.stringify(legacyScopes)})`,
      );
    } finally {
      old.close();
    }
    SqliteMigrations.apply(path);
    const current = SqliteDatabase.open(path);
    try {
      expect(current.db.select().from(repositoryAnalysisRun).get()?.onboardingMode).toBe(
        OnboardingMode.Batched,
      );
      const unexpected = () => {
        throw new Error('Legacy run must not use new assignment or hosted work');
      };
      const protocol = new ExtractionAdmission({
        inputs: {
          plan: unexpected,
          prepare: unexpected,
          expirePreparation: unexpected,
          ...(checkpoint === 'with a sealed whole-file cursor' && {
            batchedInvestigations: true as const,
          }),
          ...(checkpoint === 'with pre-amendment seal' && { continueInvestigation: unexpected }),
        },
        artifacts,
        verifySelection: unexpected,
        verifyFragment: unexpected,
      });
      const worker = new RepositoryExtraction({
        protocol,
        artifacts,
        registry,
        store: new SqliteExtractionStore(current.db),
        remote: { reserve: unexpected, start: unexpected, observe: unexpected },
      });
      await worker.runDueWork({ now, signal: new AbortController().signal });
      expect(current.db.select().from(repositoryMapStage).all()).toHaveLength(0);
      expect(current.db.select().from(repositoryExtraction).get()?.scopes?.[0]?.turnId).toBe(
        'old-turn',
      );
      expect(current.db.select().from(repositoryExtraction).get()?.scopes?.[0]?.reason).toBe(
        'legacy-plan-requires-restart',
      );
      expect(
        current.db.select().from(repositoryMapPublication).all(),
        'upgrade must hold the unfinished previous-generation checkpoint',
      ).toHaveLength(0);
      expect(current.db.select().from(architectureWorkspace).get()?.currentRevision).toBeNull();
    } finally {
      current.close();
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
