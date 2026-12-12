import type { RecordId, SnapshotId } from '@narys/semantic-model';
import type { ArtifactDigest } from '@narys/shared/architecture';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgresDatabase } from '@narys/shared/architecture/infrastructure/adapters/postgres/database-postgres';
import type { TrackedRepositoryEntry } from '@narys/shared/architecture/domain/repository-analysis';
import { GitTreePath } from '@narys/shared/architecture/domain/git-tree-path';
import { LocalExtractionArtifacts } from '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts';
import { PostgresIntegrationDiscoveryStore } from '@narys/shared/architecture/infrastructure/stores/integration-discovery-postgres';
import { SirRevisionDeclarations } from '../../../worker/src/feature/semantic-model/domain/sir-revision-declarations';
import { SirSnapshot } from '@narys/semantic-model/domain/sir-snapshot';
import { TypeScriptSirAnalysis } from '../../../worker/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis';
import { PostgresSirJobs } from '../../../worker/src/feature/semantic-model/infrastructure/persistence/postgres-sir-jobs';
import { PostgresSirStore } from '@narys/shared/workspace-publication/infrastructure/persistence/postgres-sir-store';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { RecordKinds } from '@narys/semantic-model/vocabulary';
import { CanonicalPublicationFixture } from '../support/canonical-publication-fixture';
import { TaskBoardPublicationFixture } from '../support/taskboard-publication-fixture';
import {
  architectureComparisonFixture,
  browserWorkspace,
  groupedCallsFixture,
  requestJourneyFiles,
  structureLimitFixture,
  structurePagingFixture,
} from './workspace-data';

export type BrowserFixture = 'default' | 'scoped' | 'work-limit';

class BrowserWorkspaceFixture {
  private constructor() {}

  /** Publishes compiler-generated browser fixtures through the real canonical job and snapshot stores. */
  public static async publishBrowserWorkspace(
    this: void,
    databaseUrl: string,
    artifactsDirectory: string,
    merge: boolean,
    variant: BrowserFixture = 'default',
  ): Promise<{
    readonly snapshotId: SnapshotId;
    readonly inventoryId: ArtifactDigest;
    readonly moduleId: RecordId | undefined;
    readonly pagingModuleId: RecordId | undefined;
    readonly groupedCallsModuleId: RecordId | undefined;
    readonly requestApplicationId: RecordId<typeof RecordKinds.Application> | undefined;
    readonly journey: ReturnType<typeof TaskBoardPublicationFixture.journeyRecords> | undefined;
  }> {
    const fixture = browserWorkspace;
    const database = PostgresDatabase.open(databaseUrl);
    try {
      const now = Date.now();
      const store = new PostgresSirStore(database.db, new SirSnapshotSchema());
      const jobs = new PostgresSirJobs(database.db, store);
      const origin = {
        repository: fixture.repository,
        revision: merge ? fixture.mergeRevision : fixture.initialRevision,
      };
      if (merge) {
        const discovery = new PostgresIntegrationDiscoveryStore(database.db);
        const lease = await discovery.claimScan(fixture.id, now);
        if (lease === undefined) throw new Error('Expected to claim the fixture branch frontier.');
        const complete = await discovery.finishScan(
          lease,
          {
            frontier: fixture.mergeRevision,
            integrations: [
              {
                revisions: { before: fixture.initialRevision, after: fixture.mergeRevision },
                attribution: {
                  kind: 'branch',
                  reason: 'No attributed pull request in the fixture.',
                },
                branch: 'main',
                records: [],
                committedAt: '2026-12-05T00:00:00.000Z',
              },
            ],
          },
          now,
        );
        if (!complete) throw new Error('Unable to verify the fixture merge.');
      }
      await jobs.synchronize(
        { id: fixture.id, repository: fixture.repository, revision: fixture.initialRevision },
        now,
      );
      const job = await jobs.claim(fixture.id, now);
      if (job?.revision !== origin.revision) throw new Error('Unexpected canonical browser job.');
      const bytes = Buffer.from(merge ? fixture.changedSource : fixture.source);
      const scopedFiles =
        variant === 'scoped'
          ? [
              ...[structurePagingFixture, groupedCallsFixture, ...requestJourneyFiles].map(
                ({ path, source }) => ({
                  path,
                  bytes: Buffer.from(source),
                }),
              ),
              {
                path: architectureComparisonFixture.path,
                bytes: Buffer.from(
                  merge
                    ? architectureComparisonFixture.changedSource
                    : architectureComparisonFixture.source,
                ),
              },
              ...TaskBoardPublicationFixture.files(),
            ]
          : variant === 'work-limit'
            ? [
                {
                  path: structureLimitFixture.path,
                  bytes: Buffer.from(structureLimitFixture.source),
                },
              ]
            : [];
      const artifacts = new LocalExtractionArtifacts(artifactsDirectory);
      const binding = {
        workspaceId: fixture.id,
        repositoryId: fixture.repository,
        commit: origin.revision,
      };
      const sourceFiles = [{ path: fixture.path, bytes }, ...scopedFiles];
      const inventory = await artifacts.write(
        Buffer.from(
          JSON.stringify({
            ...binding,
            pathEncoding: 1,
            runId: `${fixture.id}/${origin.revision}`,
            entries: BrowserWorkspaceFixture.#fixtureInventory([
              ...sourceFiles,
              {
                path: merge ? 'existing.md' : 'removed.md',
                bytes: Buffer.from('# Browser inventory fixture\n'),
              },
            ]),
          }),
        ),
      );
      await artifacts.pinInventory(binding, inventory);
      const input = {
        origin,
        files: sourceFiles,
        startedAt: '2026-12-05T00:00:00Z',
      };
      const analysis = new TypeScriptSirAnalysis();
      const assemble = () => {
        const structure = analysis.extract(input);
        if (variant !== 'scoped')
          return {
            draft: CanonicalPublicationFixture.withArchitecture(
              structure,
              origin,
              fixture.path,
              bytes,
            ),
            requestApplicationId: undefined,
          };
        const request = CanonicalPublicationFixture.withItemsApi(structure, origin);
        return {
          draft: TaskBoardPublicationFixture.bind(request.draft, origin),
          requestApplicationId: request.requestApplicationId,
        };
      };
      const { draft, requestApplicationId } = assemble();
      // Ontology conformance is exercised against Jena in the integration suite.
      const snapshot = await SirSnapshot.admit(
        draft,
        {
          primary: origin,
          dependencies: [],
          source: {
            read: (_origin, path) => input.files.find((file) => file.path === path)?.bytes,
          },
        },
        { verify: () => Promise.resolve() },
        {
          verify: (candidate) => {
            if (candidate.snapshotId !== assemble().draft.candidate().snapshotId)
              throw new Error('Fixture admission changed the reconstructed source findings.');
            return Promise.resolve();
          },
        },
      );
      const { extraction, evidence } = CanonicalPublicationFixture.admitted(
        job,
        snapshot,
        inventory,
        2 + scopedFiles.length,
      );
      await jobs.publish(
        job,
        snapshot,
        SirRevisionDeclarations.collect(
          snapshot.serialize(),
          new Map(input.files.map(({ path, bytes }) => [path, bytes])),
        ),
        Date.now(),
        extraction,
        evidence,
      );
      if (merge && !(await jobs.compareNext(fixture.id)))
        throw new Error('Fixture comparison was not published.');
      const data = snapshot.serialize();
      const moduleId = (path: string) => {
        const key = CanonicalIdentity.sourceModuleKey(path).key;
        return data.records.find(
          (record) => record.kind === RecordKinds.SourceModule && record.identity.key === key,
        )?.id;
      };
      return {
        snapshotId: data.snapshotId,
        inventoryId: inventory,
        moduleId: moduleId(fixture.path),
        pagingModuleId: variant === 'scoped' ? moduleId(structurePagingFixture.path) : undefined,
        groupedCallsModuleId: variant === 'scoped' ? moduleId(groupedCallsFixture.path) : undefined,
        requestApplicationId,
        journey:
          variant === 'scoped' ? TaskBoardPublicationFixture.journeyRecords(data) : undefined,
      };
    } finally {
      await database.close();
    }
  }

  static #fixtureInventory(
    files: readonly { readonly path: string; readonly bytes: Uint8Array }[],
  ): readonly TrackedRepositoryEntry[] {
    const directory = mkdtempSync(join(tmpdir(), 'narys-browser-inventory-'));
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
      if (key.startsWith('GIT_')) delete env[key];
    }
    const git = (args: readonly string[], input?: string | Uint8Array) =>
      execFileSync('git', ['--git-dir', directory, ...args], { env, input }).toString('utf8');
    try {
      git(['init', '--quiet', '--bare', '--object-format=sha1', '--template=']);
      const index = files.map(({ path, bytes }) => {
        const objectId = git(['hash-object', '-w', '--stdin'], bytes).trim();
        return `100644 ${objectId}\t${path}\0`;
      });
      git(['update-index', '-z', '--index-info'], index.join(''));
      const tree = git(['write-tree']).trim();
      return git(['ls-tree', '-r', '-t', '--full-tree', '-z', tree])
        .split('\0')
        .filter(Boolean)
        .map((entry) => {
          const separator = entry.indexOf('\t');
          const [mode, , objectId] = entry.slice(0, separator).split(' ');
          if (separator < 0 || (mode !== '100644' && mode !== '040000') || objectId === undefined)
            throw new Error('Invalid browser fixture Git tree entry.');
          return { mode, objectId, path: GitTreePath.fromText(entry.slice(separator + 1)) };
        });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

export const publishBrowserWorkspace = BrowserWorkspaceFixture.publishBrowserWorkspace;
